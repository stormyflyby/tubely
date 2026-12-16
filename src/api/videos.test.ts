import { expect, test, describe } from "bun:test";
import { getVideoAspectRatio } from "./videos";

describe("Get Aspect Ratios", () => {
  test("Landscape", async () => {
    const filePath = "samples/boots-video-horizontal.mp4";
    const result = await getVideoAspectRatio(filePath);
    expect(result).toEqual("landscape");
  });
  test("Portrait", async () => {
    const filePath = "samples/boots-video-vertical.mp4";
    const result = await getVideoAspectRatio(filePath);
    expect(result).toEqual("portrait");
  });
});
