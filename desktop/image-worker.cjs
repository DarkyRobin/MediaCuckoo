// Run Sharp outside Electron's main process so a native encode can be cancelled
// without blocking navigation or leaving a writer attached to the temp file.
const sharp = require("sharp");

async function convert(input, output, options) {
  const { format, limit, quality, compressionLevel } = options;
  const image = sharp(input, { pages: 1, failOn: "warning" });
  const source = await image.metadata();
  if (!["jpeg", "png", "webp", "gif", "tiff", "heif"].includes(source.format))
    throw Error("Unsupported image contents.");
  let { width, height } = source.autoOrient;
  image.autoOrient();
  if (options.crop) {
    const crop = options.crop;
    const left = Math.floor((width * crop.left) / 100);
    const top = Math.floor((height * crop.top) / 100);
    width = Math.max(
      1,
      Math.floor((width * (100 - crop.left - crop.right)) / 100),
    );
    height = Math.max(
      1,
      Math.floor((height * (100 - crop.top - crop.bottom)) / 100),
    );
    image.extract({ left, top, width, height });
  }
  if (limit) {
    const [long, short] = limit;
    image.resize({
      width: width >= height ? long : short,
      height: width >= height ? short : long,
      fit: "inside",
      withoutEnlargement: true,
    });
  }
  switch (format) {
    case "JPG":
      image.flatten({ background: "#ffffff" }).jpeg({ quality });
      break;
    case "PNG":
      image.png({ compressionLevel });
      break;
    case "WEBP":
      image.webp({ quality });
      break;
    case "AVIF":
      image.avif({ quality, effort: 4 });
      break;
    default:
      throw Error("Unsupported image output.");
  }
  const written = await image.toFile(output);
  process.send({ status: "verifying" });
  const check = sharp(output, { failOn: "warning" });
  const meta = await check.metadata();
  const expected = { JPG: "jpeg", PNG: "png", WEBP: "webp", AVIF: "heif" };
  if (
    meta.format !== expected[format] ||
    meta.width !== written.width ||
    meta.height !== written.height ||
    (format === "AVIF" && meta.compression !== "av1")
  )
    throw Error("The saved image did not match the requested format or size.");
  // Reading metadata alone may succeed on a truncated file. Decode all pixels.
  await check.stats();
  process.send({ status: "verified" });
}

const [input, output, options] = process.argv.slice(2);
convert(input, output, JSON.parse(options)).catch((error) => {
  const message = /\.heic$/i.test(input)
    ? "Cannot decode this HEIC file. Try a JPEG or PNG copy."
    : error.message;
  process.send({ error: message });
  process.exitCode = 1;
});
