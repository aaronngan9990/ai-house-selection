const B_COMMUNITY_DIRECTION_RULES = {
  北向: {
    buildings: new Set(["9#", "10#", "11#"]),
  },
  东向: {
    buildings: new Set(["1#", "8#", "9#"]),
  },
  西向: {
    buildings: new Set(["4#", "5#", "11#"]),
  },
};

function getVisibleLandscapeNotes(house, building) {
  const notes = building.landscapeNotes || {};

  if (house.communityId !== "B") {
    return notes;
  }

  const filtered = {};
  for (const [direction, note] of Object.entries(notes)) {
    const rule = B_COMMUNITY_DIRECTION_RULES[direction];
    if (!rule || rule.buildings.has(house.buildingNo)) {
      filtered[direction] = note;
    }
  }

  return filtered;
}

function buildHouseDescription(house, building) {
  const parts = [
    `${house.communityName}${house.buildingNo}${house.unit}${house.layout}户型，建筑面积 ${house.area.toFixed(2)}㎡`,
    `当前查看 ${house.selectedFloor} 层`,
    `视野为${house.viewLevel}`,
    `西晒情况为${house.westSunLevel}`,
    `噪音环境为${house.noiseDescription}`,
  ];

  const landscapeEntries = Object.entries(getVisibleLandscapeNotes(house, building));
  if (landscapeEntries.length > 0) {
    const summary = landscapeEntries
      .map(([direction, note]) => `${direction}可看${note}`)
      .join("；");
    parts.push(`小区景观参考：${summary}`);
  }

  return `${parts.join("，")}。`;
}

module.exports = {
  buildHouseDescription,
};
