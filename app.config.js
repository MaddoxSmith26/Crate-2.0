/**
 * app.json holds the settings. This only adds the folder the hosted copy
 * lives in (GitHub Pages serves it from /Crate-2.0), set by the build script.
 */
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, ...(process.env.CRATE_BASE_URL ? { baseUrl: process.env.CRATE_BASE_URL } : {}) },
});
