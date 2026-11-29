import sharp from "sharp";
import { AppError } from "../../core/http/errors.js";

export const AVATAR_SIZE_PX = 512;
export const AVATAR_MIN_SIDE_PX = 128;
export const AVATAR_MAX_INPUT_PIXELS = 25_000_000;
const AVATAR_WEBP_QUALITY = 82;
const ORIENTATIONS_SWAPPING_SIDES = new Set([5, 6, 7, 8]);

function unreadable(cause?: unknown): AppError {
  return new AppError("image_unreadable", "We couldn't read that image. Try another picture.", {
    cause,
  });
}

function tooSmall(): AppError {
  return new AppError(
    "image_too_small",
    `Use a picture at least ${String(AVATAR_MIN_SIDE_PX)} × ${String(AVATAR_MIN_SIDE_PX)} pixels.`,
  );
}

function openImage(path: string) {
  return sharp(path, {
    limitInputPixels: AVATAR_MAX_INPUT_PIXELS,
    failOn: "truncated",
    pages: 1,
  });
}

// sharp writes no metadata unless asked, so EXIF, GPS, XMP and comments never reach the output.
export async function renderAvatar(path: string): Promise<Buffer> {
  const metadata = await openImage(path)
    .metadata()
    .catch((error: unknown) => {
      throw unreadable(error);
    });
  const width = metadata.width;
  const height = metadata.height;
  if (width * height > AVATAR_MAX_INPUT_PIXELS) {
    throw unreadable();
  }
  const swapped = ORIENTATIONS_SWAPPING_SIDES.has(metadata.orientation ?? 1);
  const upright = swapped ? { width: height, height: width } : { width, height };
  if (upright.width < AVATAR_MIN_SIDE_PX || upright.height < AVATAR_MIN_SIDE_PX) {
    throw tooSmall();
  }
  try {
    return await openImage(path)
      .rotate()
      .resize(AVATAR_SIZE_PX, AVATAR_SIZE_PX, { fit: "cover", position: sharp.strategy.attention })
      .webp({ quality: AVATAR_WEBP_QUALITY })
      .toBuffer();
  } catch (error) {
    throw unreadable(error);
  }
}
