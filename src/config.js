const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

module.exports = {
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 3000),
  projectRoot,
  dataRoot: projectRoot,
  publicRoot: path.join(projectRoot, "public"),
};
