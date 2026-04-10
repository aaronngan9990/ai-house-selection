const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");

const { host, port, publicRoot, dataRoot } = require("./config");
const { loadDataset } = require("./services/dataLoader");
const { getFloorsForBuildings, getHousesForBuildingsAndFloor, getRecommendedBuildings } = require("./services/filterService");
const { readRequestBody, sendJson } = require("./utils");

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function serveFile(response, filePath) {
  if (!fs.existsSync(filePath)) {
    sendJson(response, 404, { error: "File not found" });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  response.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });

  fs.createReadStream(filePath).pipe(response);
}

function safeJoin(basePath, targetPath) {
  const resolved = path.resolve(basePath, `.${targetPath}`);
  return resolved.startsWith(basePath) ? resolved : null;
}

function resolveCommunityImagePath(rawPathname) {
  const segments = rawPathname.split("/").filter(Boolean);
  if (segments.length !== 4 || segments[1] !== "images") {
    return null;
  }

  const [communityNameRaw, , folderNameRaw, fileNameRaw] = segments;
  const communityName = decodeURIComponent(communityNameRaw);
  const folderName = decodeURIComponent(folderNameRaw);
  const fileName = decodeURIComponent(fileNameRaw);

  if (!["总平面图", "户型图"].includes(folderName)) {
    return null;
  }

  const filePath = path.join(dataRoot, communityName, folderName, fileName);
  return fs.existsSync(filePath) ? filePath : null;
}

async function handleApi(request, response, pathname) {
  const dataset = loadDataset();

  if (request.method === "GET" && pathname === "/api/summary") {
    sendJson(response, 200, {
      communities: dataset.communities.map((community) => ({
        id: community.id,
        name: community.name,
        sitePlanImageUrl: community.sitePlanImageUrl,
      })),
      buildingCount: dataset.buildings.length,
      houseCount: dataset.houses.length,
    });
    return;
  }

  if (request.method === "POST" && pathname === "/api/recommend-buildings") {
    const body = await readRequestBody(request);
    const result = getRecommendedBuildings(dataset, body);
    sendJson(response, 200, {
      filters: result.filters,
      requestedFilters: result.requestedFilters,
      fallbackApplied: result.fallbackApplied,
      relaxedConditions: result.relaxedConditions,
      count: result.buildings.length,
      buildings: result.buildings,
    });
    return;
  }

  if (request.method === "POST" && pathname === "/api/floors") {
    const body = await readRequestBody(request);
    const floors = getFloorsForBuildings(dataset, body.filters, body.buildingIds);
    sendJson(response, 200, {
      buildingIds: body.buildingIds || [],
      floors,
    });
    return;
  }

  if (request.method === "POST" && pathname === "/api/houses") {
    const body = await readRequestBody(request);
    const houses = getHousesForBuildingsAndFloor(dataset, body.filters, body.buildingIds, body.floor, body.houseIds);
    sendJson(response, 200, {
      buildingIds: body.buildingIds || [],
      floor: Number(body.floor),
      count: houses.length,
      houses,
    });
    return;
  }

  sendJson(response, 404, { error: "API not found" });
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);
    const rawPathname = url.pathname;
    const pathname = decodeURI(rawPathname);

    if (pathname.startsWith("/api/")) {
      await handleApi(request, response, pathname);
      return;
    }

    if (pathname.startsWith("/assets/")) {
      const relativeAssetPath = pathname.replace("/assets", "");
      const filePath = safeJoin(dataRoot, relativeAssetPath);

      if (!filePath) {
        sendJson(response, 400, { error: "Invalid asset path" });
        return;
      }

      serveFile(response, filePath);
      return;
    }

    const communityImagePath = resolveCommunityImagePath(rawPathname);
    if (communityImagePath) {
      serveFile(response, communityImagePath);
      return;
    }

    const publicPath = pathname === "/" ? "/index.html" : pathname;
    const filePath = safeJoin(publicRoot, publicPath);
    if (!filePath) {
      sendJson(response, 400, { error: "Invalid file path" });
      return;
    }

    serveFile(response, filePath);
  } catch (error) {
    sendJson(response, 500, {
      error: error.message,
    });
  }
});

server.listen(port, host, () => {
  process.stdout.write(`选房系统已启动：http://${host}:${port}\n`);
});
