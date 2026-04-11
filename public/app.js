const COMMUNITY_LABELS = {
  A: "云璟",
  B: "茂源云璞",
};

const COMMUNITY_ORDER = ["A", "B"];

const state = {
  filters: {
    areaOption: "",
    excludeWestSun: false,
    requireGoodView: false,
    position: "",
  },
  effectiveFilters: null,
  selectedBuildingIds: [],
  floor: null,
  recommendedBuildings: [],
};
const houseCardPayloads = new Map();

const filtersForm = document.getElementById("filters-form");
const buildingResults = document.getElementById("building-results");
const buildingHint = document.getElementById("building-hint");
const floorResults = document.getElementById("floor-results");
const houseResults = document.getElementById("house-results");
const areaOptions = document.getElementById("area-options");
const imageModal = document.getElementById("image-modal");
const modalImage = document.getElementById("modal-image");
const modalZoomInButton = document.getElementById("modal-zoom-in");
const modalZoomOutButton = document.getElementById("modal-zoom-out");
const modalZoomResetButton = document.getElementById("modal-zoom-reset");
const filtersMessage = document.getElementById("filters-message");
const toggleWestSun = document.getElementById("toggle-west-sun");
const toggleGoodView = document.getElementById("toggle-good-view");
const positionInputs = document.querySelectorAll('input[name="position"]');
const positionOptions = document.querySelectorAll(".radio-option");
const modalState = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  pointerId: null,
  pointers: new Map(),
  startX: 0,
  startY: 0,
  originOffsetX: 0,
  originOffsetY: 0,
  pinchStartDistance: 0,
  pinchStartScale: 1,
  lastTouchEndAt: 0,
  hadMultiTouch: false,
  ignoreTouchToggleUntil: 0,
};

function setText(element, text) {
  if (element) {
    element.textContent = text;
  }
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function joinOrFallback(value, fallback = "暂无") {
  const items = toArray(value).filter(Boolean);
  return items.length > 0 ? items.join(" / ") : fallback;
}

function numberOrFallback(value, fallback = "--") {
  return Number.isFinite(value) ? value.toFixed(2) : fallback;
}

function getSelectedRecommendedBuildings() {
  const idSet = new Set(state.selectedBuildingIds);
  return state.recommendedBuildings.filter((building) => idSet.has(building.id));
}

function getSelectedRecommendedHouseIds() {
  const houseIds = new Set();
  for (const building of getSelectedRecommendedBuildings()) {
    for (const houseId of toArray(building.matchedHouseIds)) {
      houseIds.add(houseId);
    }
  }
  return Array.from(houseIds);
}

function invalidateRecommendation(reason = "筛选条件已变更，请重新点击“推荐楼栋”。") {
  state.selectedBuildingIds = [];
  state.floor = null;
  state.recommendedBuildings = [];
  state.effectiveFilters = null;
  setText(buildingHint, reason);
  buildingResults.innerHTML = "请根据当前筛选条件重新推荐楼栋。";
  buildingResults.className = "community-sections empty";
  floorResults.innerHTML = "请先重新推荐并选择楼栋。";
  floorResults.className = "floor-panel empty";
  houseResults.innerHTML = "请先选择楼层。";
  houseResults.className = "house-list empty";
}

function getFloorsFromSelectedBuildings() {
  const floors = new Set();

  for (const building of getSelectedRecommendedBuildings()) {
    for (const floor of toArray(building.matchedFloors)) {
      floors.add(floor);
    }
  }

  return Array.from(floors).sort((a, b) => a - b);
}

areaOptions?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-area-option]");
  if (!button) {
    return;
  }

  const nextValue = button.dataset.areaOption;
  const newValue = state.filters.areaOption === nextValue ? "" : nextValue;
  const changed = state.filters.areaOption !== newValue;
  state.filters.areaOption = newValue;
  syncAreaOptionSelection();

  if (changed) {
    invalidateRecommendation();
  }
});

toggleWestSun?.addEventListener("click", () => {
  state.filters.excludeWestSun = !state.filters.excludeWestSun;
  syncToggleSelection();
  invalidateRecommendation();
});

toggleGoodView?.addEventListener("click", () => {
  state.filters.requireGoodView = !state.filters.requireGoodView;
  syncToggleSelection();
  invalidateRecommendation();
});

imageModal?.addEventListener("click", (event) => {
  if (event.target.dataset.closeModal === "true") {
    closeModal();
  }
});

modalZoomInButton?.addEventListener("click", () => adjustModalZoom(0.4));
modalZoomOutButton?.addEventListener("click", () => adjustModalZoom(-0.4));
modalZoomResetButton?.addEventListener("click", () => resetModalTransform());

modalImage?.addEventListener("dblclick", (event) => {
  event.preventDefault();
  toggleModalZoom({ clientX: event.clientX, clientY: event.clientY });
});

modalImage?.addEventListener("touchend", (event) => {
  const now = Date.now();
  if (now < modalState.ignoreTouchToggleUntil) {
    modalState.lastTouchEndAt = 0;
    return;
  }

  if (now - modalState.lastTouchEndAt < 280) {
    event.preventDefault();
    const touch = event.changedTouches?.[0];
    toggleModalZoom(touch ? { clientX: touch.clientX, clientY: touch.clientY } : undefined);
    modalState.lastTouchEndAt = 0;
    return;
  }

  modalState.lastTouchEndAt = now;
});

modalImage?.addEventListener("pointerdown", (event) => {
  if (!modalImage) {
    return;
  }

  modalState.pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY,
  });

  if (modalState.pointers.size === 2) {
    modalState.pointerId = null;
    modalImage.classList.remove("is-dragging");
    modalState.hadMultiTouch = true;
    modalState.pinchStartDistance = getPointerDistance();
    modalState.pinchStartScale = modalState.scale;
    modalImage.setPointerCapture?.(event.pointerId);
    return;
  }

  if (modalState.scale <= 1) {
    modalImage.setPointerCapture?.(event.pointerId);
    return;
  }

  modalState.pointerId = event.pointerId;
  modalState.startX = event.clientX;
  modalState.startY = event.clientY;
  modalState.originOffsetX = modalState.offsetX;
  modalState.originOffsetY = modalState.offsetY;
  modalImage.classList.add("is-dragging");
  modalImage.setPointerCapture?.(event.pointerId);
});

modalImage?.addEventListener("pointermove", (event) => {
  if (!modalImage || !modalState.pointers.has(event.pointerId)) {
    return;
  }

  modalState.pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY,
  });

  if (modalState.pointers.size === 2) {
    event.preventDefault();
    const distance = getPointerDistance();
    if (modalState.pinchStartDistance > 0) {
      setModalZoom((modalState.pinchStartScale * distance) / modalState.pinchStartDistance, getPointerCenter());
    }
    return;
  }

  if (modalState.pointerId !== event.pointerId || modalState.scale <= 1) {
    return;
  }

  event.preventDefault();
  const nextX = modalState.originOffsetX + (event.clientX - modalState.startX);
  const nextY = modalState.originOffsetY + (event.clientY - modalState.startY);
  modalState.offsetX = nextX;
  modalState.offsetY = nextY;
  clampModalOffset();
  applyModalTransform();
});

function stopModalDrag(event) {
  if (!modalImage) {
    return;
  }

  if (event) {
    modalState.pointers.delete(event.pointerId);
    modalImage.releasePointerCapture?.(event.pointerId);
  }

  if (modalState.hadMultiTouch && modalState.pointers.size < 2) {
    modalState.ignoreTouchToggleUntil = Date.now() + 350;
  }

  if (modalState.pointers.size < 2) {
    modalState.pinchStartDistance = 0;
  }

  if (modalState.pointerId === event?.pointerId || modalState.pointers.size === 0 || modalState.scale <= 1) {
    modalImage.classList.remove("is-dragging");
    modalState.pointerId = null;
  }

  if (modalState.pointers.size === 1 && modalState.scale > 1) {
    const [remainingPointerId, point] = Array.from(modalState.pointers.entries())[0];
    modalState.pointerId = remainingPointerId;
    modalState.startX = point.x;
    modalState.startY = point.y;
    modalState.originOffsetX = modalState.offsetX;
    modalState.originOffsetY = modalState.offsetY;
  }

  if (modalState.pointers.size === 0) {
    modalState.hadMultiTouch = false;
  }
}

modalImage?.addEventListener("pointerup", stopModalDrag);
modalImage?.addEventListener("pointercancel", stopModalDrag);

document.addEventListener("click", (event) => {
  const modalTrigger = event.target.closest("[data-modal-image]");
  if (!modalTrigger) {
    return;
  }

  openModal(modalTrigger.dataset.modalImage);
});

positionOptions.forEach((option) => {
  const input = option.querySelector('input[name="position"]');
  if (!input) {
    return;
  }

  option.addEventListener("click", (event) => {
    event.preventDefault();
    const wasChecked = input.checked;

    positionInputs.forEach((item) => {
      item.checked = false;
    });

    if (wasChecked) {
      state.filters.position = "";
    } else {
      input.checked = true;
      state.filters.position = input.value || "";
    }

    invalidateRecommendation();
  });
});

filtersForm?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const formData = new FormData(filtersForm);
  state.filters.position = formData.get("position") || "";
  state.selectedBuildingIds = [];
  state.floor = null;
  state.recommendedBuildings = [];
  state.effectiveFilters = null;

  if (!state.filters.areaOption) {
    setText(filtersMessage, "请先选择面积模块。");
    setText(buildingHint, "");
    buildingResults.innerHTML = "请先选择面积模块。";
    buildingResults.className = "community-sections empty";
    return;
  }

  setText(filtersMessage, "");
  setText(buildingHint, "");
  floorResults.innerHTML = "请先选择推荐楼栋。";
  floorResults.className = "floor-panel empty";
  houseResults.innerHTML = "请先选择楼层。";
  houseResults.className = "house-list empty";

  buildingResults.innerHTML = "楼栋推荐中...";
  buildingResults.className = "community-sections loading";

  try {
    const result = await postJson("/api/recommend-buildings", state.filters);
    renderRecommendationState(result);
  } catch (error) {
    console.error(error);
    buildingResults.innerHTML = `推荐楼栋失败，请稍后重试。<br><small>${escapeHtml(error.message || "未知错误")}</small>`;
    buildingResults.className = "community-sections empty";
    setText(buildingHint, "");
  }
});

function renderRecommendationState(result) {
  state.recommendedBuildings = toArray(result.buildings);
  state.effectiveFilters = result.filters || state.filters;
  setText(
    buildingHint,
    result.fallbackApplied ? `已为你放宽部分条件，展示可选楼栋：${joinOrFallback(result.relaxedConditions, "")}` : ""
  );

  renderBuildings(state.recommendedBuildings);
}

function toggleBuildingSelection(buildingId) {
  const exists = state.selectedBuildingIds.includes(buildingId);
  state.selectedBuildingIds = exists
    ? state.selectedBuildingIds.filter((id) => id !== buildingId)
    : [...state.selectedBuildingIds, buildingId];
  state.floor = null;

  syncBuildingSelection();

  if (state.selectedBuildingIds.length === 0) {
    floorResults.innerHTML = "请先选择推荐楼栋。";
    floorResults.className = "floor-panel empty";
    houseResults.innerHTML = "请先选择楼层。";
    houseResults.className = "house-list empty";
    return;
  }

  loadFloors();
}

async function loadFloors() {
  const floors = getFloorsFromSelectedBuildings();
  renderFloors(floors);
}

async function loadHouses(floor) {
  state.floor = floor;
  renderFloorHeader();
  syncFloorSelection();

  houseResults.innerHTML = "房源加载中...";
  houseResults.className = "house-list";

  try {
    const result = await postJson("/api/houses", {
      buildingIds: state.selectedBuildingIds,
      floor,
      filters: state.effectiveFilters || state.filters,
      houseIds: getSelectedRecommendedHouseIds(),
    });

    renderHouses(toArray(result.houses));
  } catch (error) {
    console.error(error);
    houseResults.innerHTML = "房源加载失败，请稍后重试。";
    houseResults.className = "house-list empty";
  }
}

function renderBuildings(buildings) {
  if (buildings.length === 0) {
    buildingResults.innerHTML = "没有符合条件的楼栋，请调整筛选条件。";
    buildingResults.className = "community-sections empty";
    return;
  }

  const grouped = groupBuildingsByCommunity(buildings);

  buildingResults.className = "community-sections";
  buildingResults.innerHTML = COMMUNITY_ORDER.map((communityId) => {
    const items = grouped[communityId] || [];
    const communityName = COMMUNITY_LABELS[communityId] || communityId;

    return `
      <section class="community-block">
        <div class="community-header">
          <div>
            <p class="community-tag">推荐楼栋</p>
            <h3>${communityName}（可选栋数：${items.length}栋）</h3>
          </div>
        </div>
        ${
          items[0]?.sitePlanImageUrl
            ? `
              <div class="site-plan-panel">
                <img
                  src="${items[0].sitePlanImageUrl}"
                  alt="${communityName}总平面图"
                  class="site-plan-image"
                  data-modal-image="${items[0].sitePlanImageUrl}"
                />
                <button type="button" class="ghost-button" data-modal-image="${items[0].sitePlanImageUrl}">
                  放大查看${communityName}总平面图
                </button>
              </div>
            `
            : ""
        }
        <div class="building-chip-list">
          ${
            items.length > 0
              ? items
                  .map((building) => {
                    const matchedUnits = joinOrFallback(building.matchedUnits);
                    const matchedLayouts = joinOrFallback(building.matchedLayouts);
                    const matchedWestSunLevels = joinOrFallback(building.matchedWestSunLevels);
                    const areaMin = numberOrFallback(building.matchedAreaMin);
                    const areaMax = numberOrFallback(building.matchedAreaMax);
                    const houseCount = Number.isFinite(building.matchedHouseCount) ? building.matchedHouseCount : 0;
                    const positionLabel = building.noiseLevel === "内园" ? "内部（内园）" : "边缘（沿街）";

                    return `
                      <button
                        type="button"
                        class="building-chip"
                        data-building-id="${building.id}"
                        aria-pressed="false"
                      >
                        <span class="building-chip-title">${building.buildingNo}</span>
                        <span class="building-chip-meta"><strong>${houseCount}</strong> 套可选房源</span>
                        <span class="building-chip-meta">面积范围 ${areaMin}㎡ - ${areaMax}㎡</span>
                        <span class="building-chip-meta">可选单元 ${matchedUnits}</span>
                        <span class="building-chip-meta">户型 ${matchedLayouts}</span>
                        <span class="building-chip-meta">视野 ${building.viewLevel || "暂无"}</span>
                        <span class="building-chip-meta">西晒 ${matchedWestSunLevels}</span>
                        <span class="building-chip-meta">楼栋位置 ${positionLabel}</span>
                        <span class="building-chip-meta">环境说明 ${building.noiseDescription || "暂无"}</span>
                      </button>
                    `;
                  })
                  .join("")
              : '<p class="empty">当前条件下该小区无推荐楼栋。</p>'
          }
        </div>
      </section>
    `;
  }).join("");

  document.querySelectorAll("[data-building-id]").forEach((button) => {
    button.addEventListener("click", () => toggleBuildingSelection(button.dataset.buildingId));
  });

  syncBuildingSelection();
}

function groupBuildingsByCommunity(buildings) {
  return buildings.reduce((groups, building) => {
    if (!groups[building.communityId]) {
      groups[building.communityId] = [];
    }
    groups[building.communityId].push(building);
    return groups;
  }, {});
}

function renderFloors(floors) {
  if (floors.length === 0) {
    const selected = getSelectedRecommendedBuildings();
    const details = selected.map((building) => `${building.buildingNo}：${joinOrFallback(building.matchedFloors, '无楼层')}`).join('；');
    floorResults.innerHTML = `当前已选楼栋没有可选楼层。<br><small>${escapeHtml(details)}</small>`;
    floorResults.className = "floor-panel empty";
    return;
  }

  floorResults.className = "floor-panel";
  floorResults.innerHTML = `
    <div class="floor-header">
      <div>
        <p class="community-tag">已选楼栋</p>
        <h3>${getSelectedBuildingLabels().join("、")}</h3>
      </div>
      <p id="current-floor-label" class="current-floor-label">当前未选择楼层</p>
    </div>
    <div class="floor-wrap">
      ${floors
        .map(
          (floor) =>
            `<button type="button" class="floor-button" data-floor="${floor}">${floor}层</button>`
        )
        .join("")}
    </div>
  `;

  document.querySelectorAll("[data-floor]").forEach((button) => {
    button.addEventListener("click", () => loadHouses(Number(button.dataset.floor)));
  });

  renderFloorHeader();
  syncFloorSelection();
}

function renderFloorHeader() {
  const label = document.getElementById("current-floor-label");
  if (!label) {
    return;
  }

  label.textContent = state.floor ? `当前选中楼层：${state.floor}层` : "当前未选择楼层";
}

function renderHouses(houses) {
  if (houses.length === 0) {
    houseResults.innerHTML = "当前楼层没有符合条件的房源。";
    houseResults.className = "house-list empty";
    return;
  }

  houseCardPayloads.clear();
  houseResults.className = "house-list";
  houseResults.innerHTML = houses
      .map(
        (house, index) => {
          const sameFloorUnits = toArray(house.sameFloorUnits);
          const cardId = `house-card-${index}`;
          houseCardPayloads.set(cardId, sameFloorUnits);
          const sameFloorMarkup = sameFloorUnits.length > 0
            ? `
              <section class="same-floor-panel">
                <div class="same-floor-header">
                  <strong>同栋单元信息</strong>
                  <span>${house.buildingNo}共 ${sameFloorUnits.length} 个单元户型，点击单元可切换介绍和户型图</span>
                </div>
                <div class="same-floor-grid">
                  ${sameFloorUnits
                    .map((unitHouse, unitIndex) => `
                        <button
                          type="button"
                          class="same-floor-unit${unitHouse.isCurrent ? " is-current" : ""}"
                          data-house-card-id="${cardId}"
                          data-unit-index="${unitIndex}"
                        >
                          <span class="same-floor-unit-title">${unitHouse.unit}</span>
                          <span class="same-floor-unit-meta">${unitHouse.area.toFixed(2)}㎡</span>
                          <span class="same-floor-unit-meta">${unitHouse.layout}户型</span>
                          <span class="same-floor-unit-meta">适用 ${unitHouse.floorRangeText}</span>
                        </button>
                      `)
                    .join("")}
                </div>
              </section>
            `
            : "";

          return `
        <article class="house-card" data-house-card-id="${cardId}">
          <div class="house-copy">
            <p class="card-tag js-house-tag">${formatCommunityName(house.communityId)} ${house.buildingNo}${house.unit}</p>
            <h3 class="js-house-title">${house.layout}户型 · ${house.area.toFixed(2)}㎡</h3>
            <p class="js-house-floor-range">适用楼层：${house.floorRangeText}</p>
            <p class="js-house-description">${house.description}</p>
            ${sameFloorMarkup}
          </div>
          ${
            house.floorPlanImageUrl
              ? `<img src="${house.floorPlanImageUrl}" alt="${formatCommunityName(house.communityId)}${house.buildingNo}${house.unit}户型图" class="floor-plan-image js-house-image" data-modal-image="${house.floorPlanImageUrl}" />`
              : "<div class='image-placeholder'>暂无户型图</div>"
          }
        </article>
          `;
        }
      )
      .join("");

  bindSameBuildingUnitCards();
}

function bindSameBuildingUnitCards() {
  document.querySelectorAll("[data-house-card-id][data-unit-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const cardId = button.dataset.houseCardId;
      const unitIndex = Number(button.dataset.unitIndex);
      const units = houseCardPayloads.get(cardId) || [];
      const unit = units[unitIndex];
      const card = document.querySelector(`.house-card[data-house-card-id="${cardId}"]`);

      if (!unit || !card) {
        return;
      }

      updateHouseCard(card, unit, button);
    });
  });
}

function updateHouseCard(card, unit, activeButton) {
  setText(card.querySelector(".js-house-tag"), `${formatCommunityName(unit.communityId)} ${unit.buildingNo}${unit.unit}`);
  setText(card.querySelector(".js-house-title"), `${unit.layout}户型 · ${unit.area.toFixed(2)}㎡`);
  setText(card.querySelector(".js-house-floor-range"), `适用楼层：${unit.floorRangeText}`);
  setText(card.querySelector(".js-house-description"), unit.description);

  const image = card.querySelector(".js-house-image");
  if (image && unit.floorPlanImageUrl) {
    image.src = unit.floorPlanImageUrl;
    image.alt = `${formatCommunityName(unit.communityId)}${unit.buildingNo}${unit.unit}户型图`;
    image.dataset.modalImage = unit.floorPlanImageUrl;
  }

  card.querySelectorAll("[data-unit-index]").forEach((unitButton) => {
    unitButton.classList.toggle("is-current", unitButton === activeButton);
  });
}

function getSelectedBuildingLabels() {
  return state.selectedBuildingIds.map((id) => {
    const [communityId, buildingNo] = id.split("_");
    return `${formatCommunityName(communityId)} ${buildingNo}`;
  });
}

function formatCommunityName(communityId) {
  return COMMUNITY_LABELS[communityId] || communityId;
}

function syncAreaOptionSelection() {
  document.querySelectorAll("[data-area-option]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.areaOption === state.filters.areaOption);
  });
}

function syncToggleSelection() {
  toggleWestSun?.classList.toggle("is-selected", state.filters.excludeWestSun);
  toggleGoodView?.classList.toggle("is-selected", state.filters.requireGoodView);
}

function syncBuildingSelection() {
  document.querySelectorAll("[data-building-id]").forEach((button) => {
    const selected = state.selectedBuildingIds.includes(button.dataset.buildingId);
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", selected ? "true" : "false");
  });
}

function syncFloorSelection() {
  document.querySelectorAll("[data-floor]").forEach((button) => {
    button.classList.toggle("is-selected", Number(button.dataset.floor) === state.floor);
  });
}

function openModal(imageUrl) {
  if (!modalImage || !imageModal) {
    return;
  }
  resetModalTransform();
  modalImage.src = imageUrl;
  imageModal.classList.remove("hidden");
}

function closeModal() {
  if (!imageModal || !modalImage) {
    return;
  }
  resetModalTransform();
  imageModal.classList.add("hidden");
  modalImage.removeAttribute("src");
}

function clampModalOffset() {
  if (!modalImage) {
    return;
  }

  const maxX = Math.max(0, (modalImage.clientWidth * (modalState.scale - 1)) / 2);
  const maxY = Math.max(0, (modalImage.clientHeight * (modalState.scale - 1)) / 2);
  modalState.offsetX = Math.min(maxX, Math.max(-maxX, modalState.offsetX));
  modalState.offsetY = Math.min(maxY, Math.max(-maxY, modalState.offsetY));
}

function applyModalTransform() {
  if (!modalImage) {
    return;
  }

  modalImage.style.transform = `translate3d(${modalState.offsetX}px, ${modalState.offsetY}px, 0) scale(${modalState.scale})`;
  modalImage.classList.toggle("is-zoomed", modalState.scale > 1);
}

function setModalZoom(nextScale, focalPoint) {
  const clampedScale = Math.min(3, Math.max(1, nextScale));
  const previousScale = modalState.scale;

  if (modalImage && focalPoint && previousScale > 0 && clampedScale !== previousScale) {
    const rect = modalImage.getBoundingClientRect();
    const pointX = focalPoint.clientX - rect.left - rect.width / 2;
    const pointY = focalPoint.clientY - rect.top - rect.height / 2;
    const ratio = clampedScale / previousScale;
    modalState.offsetX = ratio * modalState.offsetX + (1 - ratio) * pointX;
    modalState.offsetY = ratio * modalState.offsetY + (1 - ratio) * pointY;
  }

  modalState.scale = clampedScale;
  if (modalState.scale === 1) {
    modalState.offsetX = 0;
    modalState.offsetY = 0;
  } else {
    clampModalOffset();
  }
  applyModalTransform();
}

function adjustModalZoom(delta) {
  setModalZoom(modalState.scale + delta);
}

function getPointerDistance() {
  const points = Array.from(modalState.pointers.values());
  if (points.length < 2) {
    return 0;
  }

  const [first, second] = points;
  return Math.hypot(second.x - first.x, second.y - first.y);
}

function getPointerCenter() {
  const points = Array.from(modalState.pointers.values());
  if (points.length < 2) {
    return null;
  }

  const [first, second] = points;
  return {
    clientX: (first.x + second.x) / 2,
    clientY: (first.y + second.y) / 2,
  };
}

function resetModalTransform() {
  modalState.scale = 1;
  modalState.offsetX = 0;
  modalState.offsetY = 0;
  modalState.pointerId = null;
  modalState.pointers.clear();
  modalState.pinchStartDistance = 0;
  modalState.pinchStartScale = 1;
  modalState.lastTouchEndAt = 0;
  modalState.hadMultiTouch = false;
  modalState.ignoreTouchToggleUntil = 0;
  if (modalImage) {
    modalImage.classList.remove("is-dragging");
  }
  applyModalTransform();
}

function toggleModalZoom(focalPoint) {
  setModalZoom(modalState.scale > 1 ? 1 : 2.2, focalPoint);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.json();
}

syncAreaOptionSelection();
syncToggleSelection();
invalidateRecommendation("请先根据当前条件点击“推荐楼栋”。");
