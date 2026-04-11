const { matchesArea } = require("../utils");
const { buildHouseDescription } = require("./descriptionService");

const BLOCKED_VIEW_LEVELS = new Set(["中遮挡", "严重遮挡"]);
const BLOCKED_WEST_SUN_LEVELS = new Set(["中等西晒", "严重西晒"]);

function normalizeFilters(filters = {}) {
  const areaOption = String(filters.areaOption || "").trim();
  const areaRangeMap = {
    "40": [40, 50],
    "60": [60, 70],
    "90": [90, 100],
    "110": [110, 120],
    "130": [130, 140],
    "150": [150, 160],
    "200": [200, 240],
  };
  const [minArea, maxArea] = areaRangeMap[areaOption] || [];

  return {
    areaOption,
    minArea,
    maxArea,
    excludeWestSun: Boolean(filters.excludeWestSun),
    requireGoodView: Boolean(filters.requireGoodView),
    position: filters.position === "内部" || filters.position === "边缘" ? filters.position : "",
  };
}

function houseMatchesAreaOnly(house, filters) {
  if (filters.requireSelected !== false && !house.selected) {
    return false;
  }

  return matchesArea(house.area, filters.minArea, filters.maxArea);
}

function houseMatchesPosition(house, filters) {
  if (!filters.position) {
    return true;
  }

  const expected = filters.position === "内部" ? "内园" : "边缘";
  return house.noiseLevel === expected;
}

function houseMatchesFilters(house, filters) {
  if (!houseMatchesAreaOnly(house, filters)) {
    return false;
  }

  if (!houseMatchesPosition(house, filters)) {
    return false;
  }

  if (filters.excludeWestSun && BLOCKED_WEST_SUN_LEVELS.has(house.westSunLevel)) {
    return false;
  }

  if (filters.requireGoodView && BLOCKED_VIEW_LEVELS.has(house.viewLevel)) {
    return false;
  }

  return true;
}

function enrichBuildingWithMatches(building, buildingHouses) {
  const areas = buildingHouses.map((house) => house.area);

  return {
    ...building,
    matchedHouseIds: buildingHouses.map((house) => house.id),
    matchedHouseCount: buildingHouses.length,
    matchedUnits: Array.from(new Set(buildingHouses.map((house) => house.unit))).sort((a, b) =>
      a.localeCompare(b, "zh-CN")
    ),
    matchedLayouts: Array.from(new Set(buildingHouses.map((house) => house.layout))).sort((a, b) =>
      a.localeCompare(b, "zh-CN")
    ),
    matchedWestSunLevels: Array.from(new Set(buildingHouses.map((house) => house.westSunLevel))),
    matchedFloors: Array.from(new Set(buildingHouses.flatMap((house) => house.floors))).sort((a, b) => a - b),
    matchedAreaMin: Math.min(...areas),
    matchedAreaMax: Math.max(...areas),
  };
}

function buildRecommendation(dataset, filters) {
  const matchedHouses = dataset.houses.filter((house) => houseMatchesFilters(house, filters));
  const buildingIds = new Set(matchedHouses.map((house) => house.buildingId));

  const buildings = dataset.buildings
    .filter((building) => buildingIds.has(building.id))
    .map((building) => enrichBuildingWithMatches(building, matchedHouses.filter((house) => house.buildingId === building.id)))
    .sort((a, b) => a.communityId.localeCompare(b.communityId) || Number.parseInt(a.buildingNo, 10) - Number.parseInt(b.buildingNo, 10));

  return { matchedHouses, buildings };
}

function hasSelectedHouseInArea(dataset, filters) {
  return dataset.houses.some((house) => {
    if (!house.selected) {
      return false;
    }

    return matchesArea(house.area, filters.minArea, filters.maxArea);
  });
}

function getRecommendedBuildings(dataset, rawFilters) {
  const filters = normalizeFilters(rawFilters);
  const relaxedConditions = [];
  let fallbackApplied = false;

  let result = buildRecommendation(dataset, filters);

  if (result.buildings.length === 0) {
    const fallbackFilters = { ...filters };

    if (fallbackFilters.requireGoodView) {
      fallbackFilters.requireGoodView = false;
      relaxedConditions.push("景观好");
      fallbackApplied = true;
      result = buildRecommendation(dataset, fallbackFilters);
    }

    if (result.buildings.length === 0 && fallbackFilters.excludeWestSun) {
      fallbackFilters.excludeWestSun = false;
      relaxedConditions.push("无西晒");
      fallbackApplied = true;
      result = buildRecommendation(dataset, fallbackFilters);
    }

    if (result.buildings.length === 0 && !hasSelectedHouseInArea(dataset, filters)) {
      const fallbackWithoutSelected = { ...fallbackFilters, requireSelected: false };
      relaxedConditions.push("参选房源");
      fallbackApplied = true;
      result = buildRecommendation(dataset, fallbackWithoutSelected);

      if (result.buildings.length > 0) {
        return {
          filters: fallbackWithoutSelected,
          requestedFilters: filters,
          fallbackApplied,
          relaxedConditions,
          matchedHouses: result.matchedHouses,
          buildings: result.buildings,
        };
      }
    }

    if (result.buildings.length > 0) {
      return {
        filters: fallbackFilters,
        requestedFilters: filters,
        fallbackApplied,
        relaxedConditions,
        matchedHouses: result.matchedHouses,
        buildings: result.buildings,
      };
    }
  }

  return {
    filters,
    requestedFilters: filters,
    fallbackApplied,
    relaxedConditions,
    matchedHouses: result.matchedHouses,
    buildings: result.buildings,
  };
}

function getFloorsForBuildings(dataset, rawFilters, buildingIds) {
  const filters = normalizeFilters(rawFilters);
  const idSet = new Set(Array.isArray(buildingIds) ? buildingIds : []);

  return Array.from(
    new Set(
      dataset.houses
        .filter((house) => idSet.has(house.buildingId))
        .filter((house) => houseMatchesAreaOnly(house, filters))
        .flatMap((house) => house.floors)
    )
  ).sort((a, b) => a - b);
}

function getHousesForBuildingsAndFloor(dataset, rawFilters, buildingIds, floor, houseIds) {
  const filters = normalizeFilters(rawFilters);
  const selectedFloor = Number(floor);
  const idSet = new Set(Array.isArray(buildingIds) ? buildingIds : []);
  const houseIdSet = new Set(Array.isArray(houseIds) ? houseIds : []);

  if ((idSet.size === 0 && houseIdSet.size === 0) || !Number.isFinite(selectedFloor)) {
    return [];
  }

  function getPreviewFloor(house) {
    if (house.floors.includes(selectedFloor)) {
      return selectedFloor;
    }

    return house.floors[0] ?? selectedFloor;
  }

  function buildBuildingUnitCards(currentHouse) {
    const building = dataset.buildings.find((item) => item.id === currentHouse.buildingId);

    return dataset.houses
      .filter((house) => house.buildingId === currentHouse.buildingId)
      .sort((a, b) => a.unit.localeCompare(b.unit, "zh-CN") || a.area - b.area)
      .map((house) => {
        const previewFloor = getPreviewFloor(house);

        return {
          id: house.id,
          communityId: house.communityId,
          communityName: house.communityName,
          buildingNo: house.buildingNo,
          unit: house.unit,
          area: house.area,
          layout: house.layout,
          floorPlanImageUrl: house.floorPlanImageUrl,
          floorRangeText: house.floorRangeText,
          previewFloor,
          isCurrent: house.id === currentHouse.id,
          description: buildHouseDescription(
            { ...house, selectedFloor: previewFloor },
            building
          ),
        };
      });
  }

  return dataset.houses
    .filter((house) => houseIdSet.size > 0 ? houseIdSet.has(house.id) : idSet.has(house.buildingId))
    .filter((house) => house.floors.includes(selectedFloor))
    .filter((house) => houseIdSet.size > 0 ? true : houseMatchesFilters(house, filters))
    .map((house) => {
      const building = dataset.buildings.find((item) => item.id === house.buildingId);

      return {
        ...house,
        selectedFloor,
        sameFloorUnits: buildBuildingUnitCards(house),
        description: buildHouseDescription(
          { ...house, selectedFloor },
          building
        ),
      };
    })
    .sort((a, b) => a.area - b.area || a.unit.localeCompare(b.unit, "zh-CN"));
}

module.exports = {
  getFloorsForBuildings,
  getHousesForBuildingsAndFloor,
  getRecommendedBuildings,
};
