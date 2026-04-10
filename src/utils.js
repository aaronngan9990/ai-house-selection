function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload, null, 2));
}

function sendText(response, statusCode, text, contentType = "text/plain; charset=utf-8") {
  response.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  response.end(text);
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let raw = "";

    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });

    request.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error("Invalid JSON request body"));
      }
    });

    request.on("error", reject);
  });
}

function normalizeImageName(fileName) {
  return String(fileName || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/(\.jpg)+$/i, ".jpg")
    .toLowerCase();
}

function normalizeNoiseTag(description) {
  return String(description || "").includes("内园") ? "内园" : "边缘";
}

function parseFloorRange(value) {
  const text = String(value || "").trim();
  if (!text) {
    return [];
  }

  if (text.includes("-")) {
    const [startText, endText] = text.split("-");
    const start = Number(startText);
    const end = Number(endText);

    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      return Array.from({ length: end - start + 1 }, (_, index) => start + index);
    }
  }

  const single = Number(text);
  return Number.isFinite(single) ? [single] : [];
}

function matchesArea(area, minArea, maxArea) {
  if (Number.isFinite(minArea) && area < minArea) {
    return false;
  }

  if (Number.isFinite(maxArea) && area > maxArea) {
    return false;
  }

  return true;
}

module.exports = {
  matchesArea,
  normalizeImageName,
  normalizeNoiseTag,
  parseFloorRange,
  readRequestBody,
  sendJson,
  sendText,
};
