const fs = require("node:fs");
const path = require("node:path");

const { dataRoot } = require("../config");
const { normalizeImageName, normalizeNoiseTag, parseFloorRange } = require("../utils");

let cachedDataset = null;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function listFiles(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => ({
      name: entry.name,
      absolutePath: path.join(dirPath, entry.name),
    }));
}

function findByKeyword(files, keyword) {
  return files.find((file) => file.name.includes(keyword));
}

function normalizeArea(area) {
  return Number(area).toFixed(2);
}

function encodePathSegment(value) {
  return encodeURIComponent(value);
}

function buildCommunityImageUrl(communityName, folderName, fileName) {
  return `/${encodePathSegment(communityName)}/images/${encodePathSegment(folderName)}/${encodePathSegment(fileName)}`;
}

function buildFloorPlanMap(files) {
  const map = new Map();
  const fallbackGroups = new Map();

  for (const file of files) {
    const directName = normalizeImageName(file.name).replace(/\.jpg$/i, "");
    map.set(`raw:${directName}`, file);

    const match = file.name.match(/^([AB])_(\d+#)_(\d+\s*单元)_(标准|复式)户型_([0-9.]+)_/);
    if (!match) {
      continue;
    }

    const [, communityId, buildingNo, rawUnit, layout, area] = match;
    const unit = rawUnit.replace(/\s+/g, "");
    const unitKey = [communityId, buildingNo, unit, layout, normalizeArea(area)].join("|");
    const fallbackKey = [communityId, buildingNo, layout, normalizeArea(area)].join("|");

    map.set(unitKey, file);

    if (!fallbackGroups.has(fallbackKey)) {
      fallbackGroups.set(fallbackKey, []);
    }
    fallbackGroups.get(fallbackKey).push(file);
  }

  for (const [fallbackKey, filesInGroup] of fallbackGroups.entries()) {
    if (filesInGroup.length === 1) {
      map.set(`fallback:${fallbackKey}`, filesInGroup[0]);
    }
  }

  return map;
}

function resolveFloorPlan(floorPlanMap, rawHouse, sourceImageName) {
  const normalizedSource = normalizeImageName(sourceImageName).replace(/\.jpg$/i, "");
  const direct = floorPlanMap.get(`raw:${normalizedSource}`);
  if (direct) {
    return direct;
  }

  const unitKey = [
    rawHouse.小区,
    rawHouse.楼号,
    String(rawHouse.单元).replace(/\s+/g, ""),
    rawHouse.户型,
    normalizeArea(rawHouse.面积),
  ].join("|");

  if (floorPlanMap.has(unitKey)) {
    return floorPlanMap.get(unitKey);
  }

  const fallbackKey = [
    rawHouse.小区,
    rawHouse.楼号,
    rawHouse.户型,
    normalizeArea(rawHouse.面积),
  ].join("|");

  return floorPlanMap.get(`fallback:${fallbackKey}`) || null;
}

function loadCommunities() {
  const directoryEntries = fs
    .readdirSync(dataRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !["rules", "public", "src"].includes(entry.name));

  const communities = [];
  const houses = [];

  for (const entry of directoryEntries) {
    const communityDir = path.join(dataRoot, entry.name);
    const dataDir = path.join(communityDir, "数据");
    const floorPlanDir = path.join(communityDir, "户型图");
    const sitePlanDir = path.join(communityDir, "总平面图");

    const dataFiles = listFiles(dataDir);
    const floorPlanFiles = listFiles(floorPlanDir);
    const sitePlanFiles = listFiles(sitePlanDir);
    const floorPlanMap = buildFloorPlanMap(floorPlanFiles);

    const mainDataFile = findByKeyword(dataFiles, "房源主数据");
    const landscapeFile = findByKeyword(dataFiles, "景观说明");
    const sitePlanFile = sitePlanFiles[0] || null;

    if (!mainDataFile) {
      continue;
    }

    const mainData = readJson(mainDataFile.absolutePath);
    const landscapeNotes = landscapeFile ? readJson(landscapeFile.absolutePath) : {};
    const communityCode = Object.values(mainData)[0]?.小区 || entry.name.replace("小区", "");

    communities.push({
      id: communityCode,
      name: entry.name,
      code: communityCode,
      dirName: entry.name,
      sitePlanImageUrl: sitePlanFile ? buildCommunityImageUrl(entry.name, "总平面图", sitePlanFile.name) : null,
      landscapeNotes,
    });

    for (const [fileName, rawHouse] of Object.entries(mainData)) {
      const floorPlan = resolveFloorPlan(floorPlanMap, rawHouse, fileName);
      const buildingId = `${communityCode}_${rawHouse.楼号}`;

      houses.push({
        id: `${buildingId}_${rawHouse.单元}_${rawHouse.户型}_${rawHouse.楼层}_${rawHouse.面积}`,
        sourceImageName: fileName,
        communityId: communityCode,
        communityName: entry.name,
        buildingNo: rawHouse.楼号,
        buildingId,
        unit: rawHouse.单元,
        layout: rawHouse.户型,
        area: Number(rawHouse.面积),
        floorRangeText: String(rawHouse.楼层),
        floors: parseFloorRange(rawHouse.楼层),
        maxFloor: Number(rawHouse.最高层),
        layoutScore: Number(rawHouse.布局分 || 0),
        selected: Boolean(rawHouse.参选),
        floorPlanImageUrl: floorPlan ? buildCommunityImageUrl(entry.name, "户型图", floorPlan.name) : null,
      });
    }
  }

  return { communities, houses };
}

function loadRules() {
  const rulesDir = path.join(dataRoot, "rules");

  return {
    viewMap: readJson(path.join(rulesDir, "视野映射.json")),
    westSunRules: readJson(path.join(rulesDir, "西晒规则.json")),
    noiseMap: readJson(path.join(rulesDir, "噪音映射.json")),
  };
}

function parseRuleGroupUnitCount(groupName) {
  const match = String(groupName).match(/(\d+)户/);
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

function resolveWestSunRule(westSunRuleGroup, buildingUnits, unitCount) {
  const exactRule = westSunRuleGroup[`${unitCount}户`];
  if (exactRule) {
    return exactRule;
  }

  const unitSet = new Set(buildingUnits);
  const fallbackEntry = Object.entries(westSunRuleGroup)
    .filter(([, rule]) => {
      const ruleUnits = Object.keys(rule || {});
      return ruleUnits.length > 0 && [...unitSet].every((unit) => ruleUnits.includes(unit));
    })
    .sort((a, b) => parseRuleGroupUnitCount(a[0]) - parseRuleGroupUnitCount(b[0]))[0];

  return fallbackEntry?.[1] || {};
}

function attachRuleTags(dataset) {
  const buildingUnitCounts = new Map();

  for (const house of dataset.houses) {
    if (!buildingUnitCounts.has(house.buildingId)) {
      buildingUnitCounts.set(house.buildingId, new Set());
    }
    buildingUnitCounts.get(house.buildingId).add(house.unit);
  }

  dataset.houses = dataset.houses.map((house) => {
    const viewRule = dataset.rules.viewMap[house.buildingId] || {};
    const noiseRule = dataset.rules.noiseMap[house.buildingId] || {};
    const unitCount = buildingUnitCounts.get(house.buildingId)?.size || 0;
    const buildingUnits = Array.from(buildingUnitCounts.get(house.buildingId) || []).sort((a, b) => a.localeCompare(b, "zh-CN"));
    const westSunRuleGroup = dataset.rules.westSunRules[house.communityId] || {};
    const westSunRule = resolveWestSunRule(westSunRuleGroup, buildingUnits, unitCount);

    return {
      ...house,
      unitCount,
      viewLevel: viewRule.视野评分 || "未知",
      viewScore: Number(viewRule.视野分 || 0),
      noiseDescription: noiseRule.描述 || "未知",
      noiseLevel: normalizeNoiseTag(noiseRule.描述 || ""),
      noiseScore: Number(noiseRule.基础噪音分 || 0),
      westSunLevel: westSunRule[house.unit] || "未知",
    };
  });

  return dataset;
}

function buildBuildings(dataset) {
  const buildingMap = new Map();

  for (const house of dataset.houses) {
    if (!buildingMap.has(house.buildingId)) {
      const community = dataset.communities.find((item) => item.id === house.communityId);
      buildingMap.set(house.buildingId, {
        id: house.buildingId,
        communityId: house.communityId,
        communityName: house.communityName,
        buildingNo: house.buildingNo,
        unitCount: house.unitCount,
        viewLevel: house.viewLevel,
        noiseLevel: house.noiseLevel,
        noiseDescription: house.noiseDescription,
        sitePlanImageUrl: community?.sitePlanImageUrl || null,
        landscapeNotes: community?.landscapeNotes || {},
        units: new Set(),
        westSunLevels: new Set(),
        floors: new Set(),
        areaMin: house.area,
        areaMax: house.area,
      });
    }

    const building = buildingMap.get(house.buildingId);
    building.units.add(house.unit);
    building.westSunLevels.add(house.westSunLevel);
    building.areaMin = Math.min(building.areaMin, house.area);
    building.areaMax = Math.max(building.areaMax, house.area);

    for (const floor of house.floors) {
      building.floors.add(floor);
    }
  }

  dataset.buildings = Array.from(buildingMap.values()).map((building) => ({
    ...building,
    units: Array.from(building.units).sort((a, b) => a.localeCompare(b, "zh-CN")),
    westSunLevels: Array.from(building.westSunLevels),
    floors: Array.from(building.floors).sort((a, b) => a - b),
  }));

  return dataset;
}

function loadDataset() {
  if (cachedDataset) {
    return cachedDataset;
  }

  const dataset = {
    ...loadCommunities(),
    rules: loadRules(),
  };

  attachRuleTags(dataset);
  buildBuildings(dataset);

  cachedDataset = dataset;
  return dataset;
}

module.exports = {
  loadDataset,
};
