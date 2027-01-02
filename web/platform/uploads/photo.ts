// Photos as devices take them are far larger than anyone needs on a screen.

/** What someone chose isn't an image that the browser can read. */
export class NotAPhoto extends Error {}

/**
 * Makes a photo at most maxSide wide and high, as a JPEG. So a device can keep
 * hundreds of them, and sends them quickly.
 */
export async function shrinkPhoto(photo: Blob, maxSide: number, quality = 0.8): Promise<Blob> {
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(photo);
  } catch {
    throw new NotAPhoto("this isn't an image the browser can read");
  }
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white"; // for transparent images, as JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((small) => (small ? resolve(small) : reject(new NotAPhoto("the image couldn't be converted"))), "image/jpeg", quality),
  );
}
