// =========================================================
// GRID (MODO CAMPO) - Visualizador de mallas, hoja de vida y geocerca 3m
// =========================================================

const MAX_FIELD_DISTANCE_METERS = 3; // Distancia máxima permitida en metros
let selectedTreeId = null;
let treeChartInstance = null;

// Distancia exacta en metros entre dos coordenadas GPS (Fórmula de Haversine)
function getDistanceMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Busca el árbol de malla activo/pendiente más cercano a la ubicación GPS actual
function findNearestGridTree(lat, lng) {
    if (!appData.trees || appData.trees.length === 0) return null;
    let closest = null;
    let minDist = Infinity;

    appData.trees.forEach(t => {
        if (t.status === 'empty') return;
        const d = getDistanceMeters(lat, lng, t.lat, t.lng);
        if (d < minDist) {
            minDist = d;
            closest = t;
        }
    });

    return closest ? { tree: closest, distance: minDist } : null;
}

// --- RENDERIZADO DE MALLAS EN EL MAPA (SOLO VISUALIZADOR) ---
function renderGridsOnMap() {
    if (!map) return;
    if (!map.hasLayer(gridLayer)) map.addLayer(gridLayer);
    gridLayer.clearLayers();

    if (!appData.grids || appData.grids.length === 0) return;

    appData.grids.forEach(grid => {
        const gridTrees = (appData.trees || []).filter(t => t.gridId === grid.id);
        const onlyRef = (typeof showOnlyReferenceTrees !== 'undefined' && showOnlyReferenceTrees);

        if (!onlyRef) {
            if (grid.type === 'irregular') {
                // Líneas reales (filas y columnas)
                (grid.rowsLines || []).forEach(r => {
                    if (r.coords && r.coords.length > 1) {
                        L.polyline(r.coords, { color: '#e9d5ff', weight: 1.5, opacity: 0.65, dashArray: '4,4' }).addTo(gridLayer);
                        addAxisLabel(r.coords[0], r.label);
                    }
                });
                (grid.colsLines || []).forEach(c => {
                    if (c.coords && c.coords.length > 1) {
                        L.polyline(c.coords, { color: '#fde68a', weight: 1.5, opacity: 0.65, dashArray: '4,4' }).addTo(gridLayer);
                        addAxisLabel(c.coords[0], c.label);
                    }
                });
            } else {
                // Malla clásica de 3 puntos
                for (let r = 0; r < grid.rows; r++) {
                    const rowTrees = gridTrees.filter(t => t.rowIdx === r).sort((a, b) => a.colIdx - b.colIdx);
                    const rowPts = rowTrees.map(t => [t.lat, t.lng]);
                    if (rowPts.length > 1) {
                        L.polyline(rowPts, { color: '#ffffff', weight: 1, opacity: 0.45, dashArray: '3,3' }).addTo(gridLayer);
                        const rowLabel = rowTrees[0].code.replace(/[0-9]/g, '');
                        addAxisLabel(rowPts[0], rowLabel);
                    }
                }
                for (let c = 0; c < grid.cols; c++) {
                    const colTrees = gridTrees.filter(t => t.colIdx === c).sort((a, b) => a.rowIdx - b.rowIdx);
                    const colPts = colTrees.map(t => [t.lat, t.lng]);
                    if (colPts.length > 1) {
                        L.polyline(colPts, { color: '#ffffff', weight: 1, opacity: 0.45, dashArray: '3,3' }).addTo(gridLayer);
                        const colLabel = colTrees[0].code.replace(/[^0-9]/g, '');
                        addAxisLabel(colPts[0], colLabel);
                    }
                }
            }
        }

        // Dibujar cada árbol / intersección
        gridTrees.forEach(tree => {
            const isRef = tree.isReference && tree.status !== 'empty';
            if (onlyRef && !isRef) return;

            let fillColor = '#f59e0b'; // Pendiente
            let borderColor = '#ffffff';
            let radius = 5;
            let weight = 1.5;
            let fillOpacity = 0.9;

            if (isRef) {
                fillColor = '#ff007f';   // Fucsia neón (Referencial)
                borderColor = '#fef08a'; // Borde amarillo brillante
                radius = 8;
                weight = 2.5;
                fillOpacity = 1;
            } else if (tree.status === 'active') {
                fillColor = '#10b981';   // Verde (Activo)
                radius = 6;
            } else if (tree.status === 'empty') {
                fillColor = '#64748b';   // Gris (Hueco / Vacío)
                radius = 4;
                fillOpacity = 0.5;
            }

            const marker = L.circleMarker([tree.lat, tree.lng], {
                color: borderColor,
                fillColor: fillColor,
                radius: radius,
                fillOpacity: fillOpacity,
                weight: weight
            }).addTo(gridLayer);

            if (isRef) marker.bringToFront();

            marker.bindTooltip(isRef ? `⭐ ${tree.code}` : tree.code, { direction: 'top', offset: [0, -6] });
            marker.on('click', () => openTreeModal(tree.id));
        });
    });
}

// Etiqueta discreta desplazada levemente para no tapar el árbol ni invadir otros sectores
function addAxisLabel(latlng, text) {
    if (!latlng || !text) return;
    const icon = L.divIcon({
        className: '',
        html: `<div class="grid-axis-label">${text}</div>`,
        iconSize: [24, 16],
        iconAnchor: [12, 22]
    });
    L.marker(latlng, { icon: icon, interactive: false }).addTo(gridLayer);
}

// --- MODAL VISUALIZADOR DE ÁRBOL (HOJA DE VIDA + EVOLUCIÓN 3σ) ---
function openTreeModal(treeId) {
    const tree = (appData.trees || []).find(t => t.id === treeId);
    if (!tree) return;
    selectedTreeId = treeId;

    const modal = document.getElementById('treeModal');
    const grid = (appData.grids || []).find(g => g.id === tree.gridId);
    const zone = (appData.zones || []).find(z => z.id === tree.zoneId);
    const tt = (appData.treeTypes || []).find(t => t.id === tree.treeTypeId);

    document.getElementById('treeModalTitle').textContent = `${tree.isReference ? '⭐ ' : ''}Árbol ${tree.code} (${grid ? grid.name : ''})`;
    document.getElementById('treeModalCoords').textContent = `Sector: ${zone ? zone.name : 'Sin sector'} | Variedad: ${tt ? tt.name : 'Sin variedad'}`;

    const statusBadge = document.getElementById('treeModalStatus');
    if (tree.status === 'active') {
        statusBadge.className = 'text-xs font-bold px-2 py-1 rounded bg-emerald-100 text-emerald-800';
        statusBadge.textContent = '🌳 Árbol Confirmado';
    } else if (tree.status === 'empty') {
        statusBadge.className = 'text-xs font-bold px-2 py-1 rounded bg-slate-200 text-slate-700';
        statusBadge.textContent = '⭕ Hueco / Sin árbol';
    } else {
        statusBadge.className = 'text-xs font-bold px-2 py-1 rounded bg-amber-100 text-amber-800';
        statusBadge.textContent = '⏳ Pendiente de Confirmar';
    }

    // Validar distancia GPS en tiempo real para habilitar o bloquear el botón de evaluación
    const btnEval = document.getElementById('btnEvalSelectedTree');
    const distInfo = document.getElementById('treeModalDistance');

    if (tree.status === 'empty') {
        distInfo.className = 'text-xs font-bold p-2 rounded bg-slate-100 text-slate-600 mb-3 text-center';
        distInfo.textContent = 'No se puede evaluar: esta intersección figura sin árbol.';
        btnEval.disabled = true;
        btnEval.className = 'w-full bg-slate-300 text-slate-500 py-2.5 rounded-lg font-bold text-sm mb-4 cursor-not-allowed';
    } else if (!currentLocation) {
        distInfo.className = 'text-xs font-bold p-2 rounded bg-amber-50 text-amber-800 border border-amber-200 mb-3 text-center';
        distInfo.textContent = '📡 Esperando señal GPS para verificar tu cercanía (máx. 3m)...';
        btnEval.disabled = true;
        btnEval.className = 'w-full bg-slate-300 text-slate-500 py-2.5 rounded-lg font-bold text-sm mb-4 cursor-not-allowed';
    } else {
        const dist = getDistanceMeters(currentLocation.lat, currentLocation.lng, tree.lat, tree.lng);
        if (dist <= MAX_FIELD_DISTANCE_METERS) {
            distInfo.className = 'text-xs font-bold p-2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 mb-3 text-center';
            distInfo.innerHTML = `<i class="fa-solid fa-location-dot mr-1"></i> Estás a <b>${dist.toFixed(1)}m</b> de este árbol (Dentro del rango ≤ ${MAX_FIELD_DISTANCE_METERS}m)`;
            btnEval.disabled = false;
            btnEval.className = 'w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-lg font-bold text-sm mb-4 shadow';
        } else {
            distInfo.className = 'text-xs font-bold p-2 rounded bg-red-50 text-red-700 border border-red-200 mb-3 text-center';
            distInfo.innerHTML = `<i class="fa-solid fa-lock mr-1"></i> Estás a <b>${dist.toFixed(1)}m</b>. Acércate a menos de ${MAX_FIELD_DISTANCE_METERS}m para evaluar este árbol.`;
            btnEval.disabled = true;
            btnEval.className = 'w-full bg-slate-300 text-slate-500 py-2.5 rounded-lg font-bold text-sm mb-4 cursor-not-allowed';
        }
    }

    switchTreeModalTab('info');
    renderTreeHistory(tree);
    populateTreeChartSelectors();
    modal.classList.remove('hidden');
}

function closeTreeModal() {
    document.getElementById('treeModal').classList.add('hidden');
    selectedTreeId = null;
}

function switchTreeModalTab(tab) {
    const tInfo = document.getElementById('treeTabInfo');
    const tEvo = document.getElementById('treeTabEvo');
    const bInfo = document.getElementById('btnTreeTabInfo');
    const bEvo = document.getElementById('btnTreeTabEvo');

    if (tab === 'info') {
        tInfo.classList.remove('hidden');
        tEvo.classList.add('hidden');
        bInfo.className = 'flex-1 py-1.5 text-xs font-bold rounded bg-indigo-600 text-white';
        bEvo.className = 'flex-1 py-1.5 text-xs font-bold rounded bg-slate-200 text-slate-600';
    } else {
        tInfo.classList.add('hidden');
        tEvo.classList.remove('hidden');
        bEvo.className = 'flex-1 py-1.5 text-xs font-bold rounded bg-purple-600 text-white';
        bInfo.className = 'flex-1 py-1.5 text-xs font-bold rounded bg-slate-200 text-slate-600';
        generateTreeEvolutionChart();
    }
}

function evaluateSelectedTree() {
    if (!selectedTreeId) return;
    const treeId = selectedTreeId;
    closeTreeModal();
    // Si el mapa estaba en pantalla completa, lo contraemos para mostrar el formulario
    const wrapper = document.getElementById('mapWrapper');
    if (wrapper && wrapper.classList.contains('map-fullscreen')) {
        toggleMapFullscreen();
    }
    startEvaluation(treeId);
}

function renderTreeHistory(tree) {
    const container = document.getElementById('treeModalHistory');
    const history = (appData.evaluations || [])
        .filter(ev => ev.treeId === tree.id)
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    if (history.length === 0) {
        container.innerHTML = '<p class="text-xs text-slate-400 italic">Este árbol aún no tiene evaluaciones registradas.</p>';
        return;
    }

    container.innerHTML = history.map(ev => {
        const dateStr = new Date(ev.timestamp).toLocaleString();
        let summary = [];
        appData.categories.forEach(cat => {
            cat.items.forEach(it => {
                if (ev.data[it.id] && ev.data[it.id].presence) {
                    summary.push(`<b>${it.name}:</b> ${ev.data[it.id].severity || 'Sí'}`);
                }
            });
        });

        return `
        <div class="p-2 bg-slate-50 border rounded text-xs mb-2">
            <div class="font-bold text-emerald-800 mb-1">${dateStr}</div>
            <div class="text-slate-600">${summary.length > 0 ? summary.join(' | ') : 'Sin incidencias registradas'}</div>
        </div>`;
    }).join('');
}

// --- EVOLUCIÓN INDIVIDUAL DEL ÁRBOL ---
function populateTreeChartSelectors() {
    const catSel = document.getElementById('treeChartCatSelect');
    if (!catSel) return;
    catSel.innerHTML = '';
    (appData.categories || []).forEach(c => {
        if (c.items.length > 0) catSel.innerHTML += `<option value="${c.id}">${c.name}</option>`;
    });
    updateTreeChartItems();
}

function updateTreeChartItems() {
    const catId = document.getElementById('treeChartCatSelect')?.value;
    const itemSel = document.getElementById('treeChartItemSelect');
    if (!itemSel) return;
    itemSel.innerHTML = '';
    const cat = (appData.categories || []).find(c => c.id === catId);
    if (cat) {
        cat.items.forEach(it => {
            itemSel.innerHTML += `<option value="${it.id}">${it.name}</option>`;
        });
    }
    generateTreeEvolutionChart();
}

function generateTreeEvolutionChart() {
    if (!selectedTreeId) return;
    const catId = document.getElementById('treeChartCatSelect')?.value;
    const itemId = document.getElementById('treeChartItemSelect')?.value;
    const noDataEl = document.getElementById('treeChartNoData');
    const canvas = document.getElementById('treeEvolutionChart');
    if (!catId || !itemId || !canvas) return;

    const cat = appData.categories.find(c => c.id === catId);
    const item = cat?.items.find(i => i.id === itemId);
    if (!item) return;

    const isQuant = item.type === 'cuantitativa';
    const evals = (appData.evaluations || [])
        .filter(ev => ev.treeId === selectedTreeId)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    if (evals.length === 0) {
        noDataEl.classList.remove('hidden');
        canvas.parentElement.classList.add('hidden');
        return;
    }

    noDataEl.classList.add('hidden');
    canvas.parentElement.classList.remove('hidden');

    const labels = evals.map(ev => new Date(ev.timestamp).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }));
    const values = evals.map(ev => {
        const d = ev.data[itemId];
        if (!d || !d.presence) return 0;
        const val = parseFloat(d.severity);
        return isNaN(val) ? 0 : val;
    });

    if (treeChartInstance) treeChartInstance.destroy();
    treeChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: isQuant ? item.name : `${item.name} (Nivel 0-4)`,
                data: values,
                borderColor: '#7e22ce',
                backgroundColor: 'rgba(126, 34, 206, 0.12)',
                borderWidth: 2.5,
                fill: true,
                tension: 0.3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: { beginAtZero: true, max: isQuant ? undefined : 4 }
            }
        }
    });
}