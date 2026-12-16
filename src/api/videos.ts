import { type ApiConfig } from "../config";
import { env, S3Client, type BunRequest } from "bun";
import { BadRequestError, NotFoundError, UserForbiddenError } from "./errors";
import { getBearerToken, validateJWT } from "../auth";
import { getVideo, updateVideo } from "../db/videos";
import { respondWithJSON } from "./json";

export async function handlerUploadVideo(cfg: ApiConfig, req: BunRequest) {
  const MAX_UPLOAD_SIZE = 1 << 30;

  const { videoId } = req.params as { videoId?: string };
  if (!videoId) {
    throw new BadRequestError("Invalid video ID");
  }

  const token = getBearerToken(req.headers);
  const userID = validateJWT(token, cfg.jwtSecret);

  console.log("uploading thumbnail for video", videoId, "by user", userID);

  const formdata = await req.formData();
  const file = formdata.get("video");

  if (!(file instanceof File)) {
    throw new BadRequestError("invalid request; expected file");
  }

  if (file.size > MAX_UPLOAD_SIZE) {
    throw new BadRequestError("file size exceeds max upload size");
  }

  if (file.type !== "video/mp4") {
    throw new BadRequestError("MP4 format required");
  }

  const data = await file.arrayBuffer();
  const video = getVideo(cfg.db, videoId);

  if (video === undefined) {
    throw new NotFoundError("video not found");
  }

  if (video.userID !== userID) {
    throw new UserForbiddenError("video not owned by user");
  }

  const dataBuffer = Buffer.from(data);

  const tempFilePath = `./tmp/${file.name}`;
  await Bun.write(tempFilePath, dataBuffer);

  const tempProcessedFilePath = await processVideoForFastStart(tempFilePath);

  const aspectRatio = await getVideoAspectRatio(tempFilePath);

  const videoFileKey = `${aspectRatio}/${videoId}.mp4`;
  const s3File = cfg.s3Client.file(videoFileKey);
  await s3File.write(Bun.file(tempProcessedFilePath), { type: file.type });

  video.videoURL = `https://${cfg.s3Bucket}.s3.${cfg.s3Region}.amazonaws.com/${videoFileKey}`;
  updateVideo(cfg.db, video);

  return respondWithJSON(200, video);
}

export async function getVideoAspectRatio(filePath: string): Promise<string> {
  const toleranceRange = 0.05;
  const landscapeRatio = 16 / 9;
  const portraitRatio = 9 / 16;

  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "json",
      filePath,
    ],
    { stderr: "pipe" },
  );

  const status = await proc.exited;
  if (status !== 0) {
    const stderrText = await new Response(proc.stderr).text();
    throw new Error(stderrText);
  }

  const stdoutText = await new Response(proc.stdout).text();

  const obj = JSON.parse(stdoutText);
  const dimensions = obj.streams[0];

  const videoRatio = dimensions.width / dimensions.height;

  if (Math.abs(videoRatio - landscapeRatio) < toleranceRange) {
    return "landscape";
  } else if (Math.abs(videoRatio - portraitRatio) < toleranceRange) {
    return "portrait";
  } else {
    return "other";
  }
}

async function processVideoForFastStart(
  inputFilePath: string,
): Promise<string> {
  const outputFilePath = inputFilePath + ".processed.mp4";

  const proc = Bun.spawn([
    "ffmpeg",
    "-i",
    inputFilePath,
    "-movflags",
    "faststart",
    "-map_metadata",
    "0",
    "-codec",
    "copy",
    "-f",
    "mp4",
    outputFilePath,
  ]);

  const status = await proc.exited;
  if (status !== 0) {
    const stderrText = await new Response(proc.stderr).text();
    throw new Error(stderrText);
  }

  return outputFilePath;
}
