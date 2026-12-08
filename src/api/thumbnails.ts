import { getBearerToken, validateJWT } from "../auth";
import { respondWithJSON } from "./json";
import { getVideo, updateVideo } from "../db/videos";
import type { ApiConfig } from "../config";
import type { BunRequest } from "bun";
import { BadRequestError, NotFoundError, UserForbiddenError } from "./errors";

export async function handlerUploadThumbnail(cfg: ApiConfig, req: BunRequest) {
  const MAX_UPLOAD_SIZE = 10 << 20;

  const { videoId } = req.params as { videoId?: string };
  if (!videoId) {
    throw new BadRequestError("Invalid video ID");
  }

  const token = getBearerToken(req.headers);
  const userID = validateJWT(token, cfg.jwtSecret);

  console.log("uploading thumbnail for video", videoId, "by user", userID);

  const formdata = await req.formData();
  const file = formdata.get("thumbnail");

  if (!(file instanceof File)) {
    throw new BadRequestError("invalid request; expected file");
  }

  const mediaType = file.type;
  const data = await file.arrayBuffer();
  const video = getVideo(cfg.db, videoId);

  if (video === undefined) {
    throw new NotFoundError("video not found");
  }

  if (video.userID !== userID) {
    throw new UserForbiddenError("video not owned by user");
  }

  const dataString = Buffer.from(data).toString("base64");

  const url = `data:${mediaType};base64,${dataString}`;
  video.thumbnailURL = url;
  updateVideo(cfg.db, video);

  return respondWithJSON(200, video);
}
