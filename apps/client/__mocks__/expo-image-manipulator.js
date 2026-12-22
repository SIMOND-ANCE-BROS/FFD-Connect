// Native module: each call returns a context whose saved image keeps the
// source URI with a "-compressed.jpg" suffix and the requested size.
const manipulate = jest.fn((uri) => {
  const size = { width: 1600, height: 1200 };
  const context = {
    resize: jest.fn((s) => {
      Object.assign(size, s);
      return context;
    }),
    renderAsync: jest.fn(async () => ({
      saveAsync: jest.fn(async () => ({
        uri: `${uri}-compressed.jpg`,
        width: size.width,
        height: size.height,
      })),
    })),
  };
  return context;
});

module.exports = {
  ImageManipulator: { manipulate },
  SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
};
