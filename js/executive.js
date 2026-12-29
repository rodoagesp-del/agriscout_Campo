// =========================================================
// EXECUTIVE - Informe Técnico Gerencial automático + PDF
// =========================================================

let execCharts = { cuaja: null, carga: null, humedad: null, raices: null };

function execNormText(str) {
    return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function execFindItem(keywords) {
    for (const cat of (appData.categories || [])) {
        for (const item of (cat.items || [])) {
            const n = execNormText(item.name);
            if (keywords.some(k => n.includes(k))) return item;
        }
    }
    return null;
}

function execGetSanidadItems() {
    const cat = (appData.categories || []).find(c => execNormText(c.name).includes('sanidad'));
    return cat ? (cat.items || []) : [];
}

function execFmtDateShort(isoDate) {
    if (!isoDate) return '-';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const m = parseInt(parts[1], 10) - 1;
    return `${parts[2]}-${months[m] || parts[1]}`;
}

function execDestroyCharts() {
    Object.keys(execCharts).forEach(k => {
        if (execCharts[k]) {
            execCharts[k].destroy();
            execCharts[k] = null;
        }
    });
}

function initExecutiveTab() {
    const ttSelect = document.getElementById('execTreeTypeSelect');
    if (ttSelect) {
        const prevVal = ttSelect.value;
        ttSelect.innerHTML = '<option value="all">Todas las Variedades</option>';
        let hassId = '';
        (appData.treeTypes || []).forEach(tt => {
            if (execNormText(tt.name).includes('hass')) hassId = tt.id;
            ttSelect.innerHTML += `<option value="${tt.id}">${tt.name}</option>`;
        });
        if (prevVal && [...ttSelect.options].some(o => o.value === prevVal)) {
            ttSelect.value = prevVal;
        } else if (hassId) {
            ttSelect.value = hassId;
        }
    }
    generateExecutiveReport();
}

function clearExecDateFilters() {
    const s = document.getElementById('execDateStart');
    const e = document.getElementById('execDateEnd');
    if (s) s.value = '';
    if (e) e.value = '';
    generateExecutiveReport();
}

function execComputeMetricsForEvals(evals, refs) {
    const n = evals.length;
    const avgNum = (item, maxValid = null) => {
        if (!item) return null;
        const vals = [];
        evals.forEach(ev => {
            const d = ev.data && ev.data[item.id];
            if (d && d.presence) {
                const v = parseFloat(d.severity);
                if (!isNaN(v) && (maxValid === null || v <= maxValid)) vals.push(v);
            }
        });
        if (vals.length === 0) return null;
        return vals.reduce((a, b) => a + b, 0) / vals.length;
    };

    const avgAllTreesNum = (item) => {
        if (!item || n === 0) return null;
        let hasAny = false;
        let sum = 0;
        evals.forEach(ev => {
            const d = ev.data && ev.data[item.id];
            if (d && d.presence) {
                const v = parseFloat(d.severity);
                if (!isNaN(v)) { sum += v; hasAny = true; }
            }
        });
        return hasAny ? (sum / n) : null;
    };

    // Cuaja (filtra atípicos >50% para evitar errores de digitación como 82%)
    const cuaja = avgNum(refs.cuaja, 50);
    const hum = avgNum(refs.humedad);
    const nit = avgNum(refs.nitrogeno);
    const fos = avgNum(refs.fosforo);
    const pot = avgNum(refs.potasio);
    const ce = avgNum(refs.ce);
    const ph = avgNum(refs.ph);
    const f1 = avgNum(refs.flor1);
    const f2 = avgNum(refs.flor2);
    const f3 = avgNum(refs.flor3);
    const frGt3 = avgAllTreesNum(refs.frutoGt3);
    const frLt3 = avgAllTreesNum(refs.frutoLt3);

    // Raíces blancas (niveles 0, 1=2/4, 2=3/4, 3=4/4)
    const rootDist = { 0: 0, 1: 0, 2: 0, 3: 0 };
    if (refs.raices) {
        evals.forEach(ev => {
            const d = ev.data && ev.data[refs.raices.id];
            if (d && d.presence) {
                const lv = Math.min(3, Math.max(1, parseInt(d.severity, 10) || 1));
                rootDist[lv]++;
            } else {
                rootDist[0]++;
            }
        });
    }
    const rootActiveCount = rootDist[1] + rootDist[2] + rootDist[3];
    const rootPct = n > 0 ? (rootActiveCount / n) * 100 : 0;

    // Sanidad
    const sanidad = [];
    refs.sanidadItems.forEach(item => {
        let count = 0;
        let lv1 = 0, lv2 = 0, lv3 = 0;
        evals.forEach(ev => {
            const d = ev.data && ev.data[item.id];
            if (d && d.presence) {
                count++;
                const lv = parseInt(d.severity, 10) || 1;
                if (lv >= 3) lv3++;
                else if (lv === 2) lv2++;
                else lv1++;
            }
        });
        if (count > 0) {
            sanidad.push({ name: item.name, count, total: n, pct: (count / n) * 100, lv1, lv2, lv3 });
        }
    });
    sanidad.sort((a, b) => (b.lv3 - a.lv3) || (b.count - a.count));

    // Detectar picos extremos de CE (>=1000) o Humedad (>=62)
    let extremeNote = null;
    if (refs.ce || refs.humedad) {
        evals.forEach(ev => {
            const ceVal = refs.ce && ev.data[refs.ce.id]?.presence ? parseFloat(ev.data[refs.ce.id].severity) : null;
            const humVal = refs.humedad && ev.data[refs.humedad.id]?.presence ? parseFloat(ev.data[refs.humedad.id].severity) : null;
            const nVal = refs.nitrogeno && ev.data[refs.nitrogeno.id]?.presence ? parseFloat(ev.data[refs.nitrogeno.id].severity) : null;
            const kVal = refs.potasio && ev.data[refs.potasio.id]?.presence ? parseFloat(ev.data[refs.potasio.id].severity) : null;

            if (ceVal !== null && ceVal >= 1000) {
                const treeObj = ev.treeId ? (appData.trees || []).find(t => t.id === ev.treeId) : null;
                const treeTxt = treeObj ? `el árbol de referencia ${treeObj.code}` : 'un punto puntual';
                if (!extremeNote || ceVal > extremeNote.ceVal) {
                    extremeNote = { ceVal, humVal, nVal, kVal, treeTxt };
                }
            }
        });
    }

    return { n, cuaja, hum, nit, fos, pot, ce, ph, f1, f2, f3, frGt3, frLt3, rootDist, rootPct, sanidad, extremeNote };
}

function execFormatRootSummary(m) {
    if (m.n === 0) return 'Sin datos';
    const pct = Math.round(m.rootPct);
    const parts = [];
    if (m.rootDist[3] > 0) parts.push(`${m.rootDist[3]} en 4/4`);
    if (m.rootDist[2] > 0) parts.push(`${m.rootDist[2]} en 3/4`);
    if (m.rootDist[1] > 0) parts.push(`${m.rootDist[1]} en 2/4`);
    if (m.rootDist[0] > 0) parts.push(`${m.rootDist[0]} sin raíces`);
    return `<b>${pct}% con raíces</b><br><span class="text-[10px] text-slate-600">${parts.join(', ')}</span>`;
}

function execFormatSanidadCell(m) {
    if (m.sanidad.length === 0) return '<span class="text-emerald-700 font-semibold">Sin incidencias</span>';
    return m.sanidad.slice(0, 4).map(s => {
        if (s.lv3 > 0) {
            return `<div><b class="text-red-700">${s.name}:</b> ${s.count}/${s.total} <span class="text-red-700 font-bold">(${s.lv3} foco con ≥5 pts)</span></div>`;
        }
        if (s.lv2 > 0) {
            return `<div><b>${s.name}:</b> ${s.count}/${s.total} (moderado ≥3 pts)</div>`;
        }
        return `<div><b>${s.name}:</b> ${s.count}/${s.total} (≥1 pt)</div>`;
    }).join('');
}

function execEvaluateRisk(zData) {
    const m = zData.latest;
    let score = 0;
    const reasons = [];

    if (m.cuaja !== null && m.cuaja < 8) { score += 3; reasons.push(`cuaja baja (${m.cuaja.toFixed(1)}%)`); }
    else if (m.cuaja !== null && m.cuaja < 10) { score += 1; reasons.push(`cuaja levemente bajo meta (${m.cuaja.toFixed(1)}%)`); }

    if (m.hum !== null && m.hum > 50) { score += 2; reasons.push(`sobrerriego alto (${m.hum.toFixed(1)}%)`); }
    else if (m.hum !== null && m.hum > 38) { score += 1; reasons.push(`humedad sobre rango (${m.hum.toFixed(1)}%)`); }

    if (m.ce !== null && m.ce >= 800) { score += 2; reasons.push(`alerta salina (CE ${Math.round(m.ce)} µS/cm)`); }
    if ((m.pot !== null && m.pot < 80) || (m.fos !== null && m.fos < 10)) { score += 1; reasons.push('déficit de P/K en suelo'); }
    if (m.rootPct < 70) { score += 2; reasons.push(`raíces limitadas (${Math.round(m.rootPct)}%)`); }

    const severePest = m.sanidad.find(s => s.lv3 > 0);
    if (severePest) { score += 2; reasons.push(`foco severo de ${severePest.name}`); }
    const spiderMite = m.sanidad.find(s => execNormText(s.name).includes('aranita') && s.pct >= 75);
    if (spiderMite) { score += 1; reasons.push('Arañita Roja generalizada'); }

    if (score >= 5) return { level: 'Riesgo Alto', badge: 'bg-red-100 text-red-800 border-red-300', reasons };
    if (score >= 3) return { level: 'Riesgo Moderado-Alto', badge: 'bg-orange-100 text-orange-800 border-orange-300', reasons };
    if (score >= 2) return { level: 'Riesgo Moderado', badge: 'bg-amber-100 text-amber-800 border-amber-300', reasons };
    return { level: 'Riesgo Bajo', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', reasons };
}

function generateExecutiveReport() {
    const container = document.getElementById('execReportSheet');
    if (!container) return;
    execDestroyCharts();

    const treeTypeId = document.getElementById('execTreeTypeSelect')?.value || 'all';
    const dateStart = document.getElementById('execDateStart')?.value || '';
    const dateEnd = document.getElementById('execDateEnd')?.value || '';

    let evals = [...(appData.evaluations || [])];
    if (treeTypeId !== 'all') {
        evals = evals.filter(e => e.treeTypeId === treeTypeId);
    }
    if (dateStart) {
        const ds = new Date(dateStart + 'T00:00:00');
        evals = evals.filter(e => new Date(e.timestamp) >= ds);
    }
    if (dateEnd) {
        const de = new Date(dateEnd + 'T23:59:59');
        evals = evals.filter(e => new Date(e.timestamp) <= de);
    }

    if (evals.length === 0) {
        container.innerHTML = `<div class="p-8 text-center text-slate-500 font-bold">No hay evaluaciones registradas con los filtros seleccionados para generar el informe gerencial.</div>`;
        return;
    }

    // Mapear ítems clave dinámicamente
    const refs = {
        cuaja: execFindItem(['cuaja']),
        humedad: execFindItem(['humedad']),
        nitrogeno: execFindItem(['nitrogeno']),
        fosforo: execFindItem(['fosforo']),
        potasio: execFindItem(['potasio']),
        raices: execFindItem(['raices']),
        ce: execFindItem(['conductividad']),
        ph: execFindItem(['ph']),
        flor1: execFindItem(['primera flor']),
        flor2: execFindItem(['segunda flor']),
        flor3: execFindItem(['tercera flor']),
        frutoGt3: execFindItem(['>3', '> 3']),
        frutoLt3: execFindItem(['<3', '< 3']),
        sanidadItems: execGetSanidadItems()
    };

    // Agrupar evaluaciones por zona y por fecha (YYYY-MM-DD)
    const zoneSummaries = [];
    const allDatesSet = new Set();

    (appData.zones || []).forEach(zone => {
        const zEvals = evals.filter(e => e.zoneId === zone.id);
        if (zEvals.length === 0) return;

        const byDate = {};
        zEvals.forEach(ev => {
            const dKey = ev.timestamp.split('T')[0];
            if (!byDate[dKey]) byDate[dKey] = [];
            byDate[dKey].push(ev);
            allDatesSet.add(dKey);
        });

        const sortedDates = Object.keys(byDate).sort();
        const latestDate = sortedDates[sortedDates.length - 1];
        const prevDate = sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : null;

        const latest = execComputeMetricsForEvals(byDate[latestDate], refs);
        const prev = prevDate ? execComputeMetricsForEvals(byDate[prevDate], refs) : null;

        const cuajaHistory = {};
        sortedDates.forEach(d => {
            cuajaHistory[d] = execComputeMetricsForEvals(byDate[d], refs).cuaja;
        });

        zoneSummaries.push({
            zone,
            latestDate,
            prevDate,
            latest,
            prev,
            cuajaHistory
        });
    });

    if (zoneSummaries.length === 0) {
        container.innerHTML = `<div class="p-8 text-center text-slate-500 font-bold">No hay evaluaciones asociadas a zonas registradas.</div>`;
        return;
    }

    // Últimas 5 jornadas para el gráfico de evolución de cuaja
    const recentDates = Array.from(allDatesSet).sort().slice(-5);
    const varietyName = treeTypeId === 'all'
        ? 'TODAS LAS VARIEDADES'
        : ((appData.treeTypes || []).find(t => t.id === treeTypeId)?.name || 'VARIEDAD').toUpperCase();

    const latestGlobalDate = recentDates[recentDates.length - 1];
    const scopeNames = zoneSummaries.map(z => z.zone.name).join(', ');
    const emissionDate = new Date().toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });

    // --- CONSTRUIR RESUMEN EJECUTIVO DINÁMICO ---
    const rankedCuaja = [...zoneSummaries].filter(z => z.latest.cuaja !== null).sort((a, b) => b.latest.cuaja - a.latest.cuaja);
    const leader = rankedCuaja[0];
    const overIrrigated = zoneSummaries.filter(z => z.latest.hum !== null && z.latest.hum > 35);
    const highCeZones = zoneSummaries.filter(z => z.latest.ce !== null && z.latest.ce >= 800);
    const severeSanidadZones = zoneSummaries.filter(z => z.latest.sanidad.some(s => s.lv3 > 0));
    const lowPKZones = zoneSummaries.filter(z => (z.latest.pot !== null && z.latest.pot < 150) || (z.latest.fos !== null && z.latest.fos < 20));

    let execSummaryText = `El corte actualizado al <b>${execFmtDateShort(latestGlobalDate)}</b> consolida el estado agronómico de <b>${zoneSummaries.length} zonas</b> (${scopeNames}). `;
    if (leader) {
        execSummaryText += `<b>${leader.zone.name}</b> lidera la campaña con <b>${leader.latest.cuaja.toFixed(1)}%</b> de cuaja promedio`;
        if (leader.latest.f1) execSummaryText += ` y calibres de primera floración en <b>${leader.latest.f1.toFixed(1)} mm</b>`;
        execSummaryText += `. `;
    }
    if (overIrrigated.length > 0) {
        execSummaryText += `En manejo hídrico, <b>${overIrrigated.map(z => `${z.zone.name} (${z.latest.hum.toFixed(1)}%)`).join(', ')}</b> superan la meta óptima de humedad (20%–35%). `;
    } else {
        execSummaryText += `La humedad de suelo se mantiene controlada dentro de los rangos técnicos objetivos. `;
    }
    if (highCeZones.length > 0) {
        execSummaryText += `Se enciende alerta de salinidad en <b>${highCeZones.map(z => `${z.zone.name} (CE ${Math.round(z.latest.ce)} µS/cm)`).join(', ')}</b>. `;
    }
    if (lowPKZones.length > 0) {
        execSummaryText += `A nivel nutricional persiste déficit de Fósforo y/o Potasio en ${lowPKZones.length} de ${zoneSummaries.length} zonas evaluadas. `;
    }
    if (severeSanidadZones.length > 0) {
        const focos = severeSanidadZones.map(z => {
            const p = z.latest.sanidad.find(s => s.lv3 > 0);
            return `${z.zone.name} (${p.name} con ≥5 puntos infectados)`;
        }).join('; ');
        execSummaryText += `En sanidad destaca atención inmediata por foco severo en: <b>${focos}</b>.`;
    } else {
        execSummaryText += `En sanidad no se registran focos severos (≥5 puntos) en el último corte.`;
    }

    // --- FILAS DE MATRIZ INTEGRADA Y NOTAS DE PICOS ---
    const extremeNotes = [];
    const matrixRows = zoneSummaries.map(z => {
        const m = z.latest;
        const prevCuajaTxt = z.prev && z.prev.cuaja !== null ? `<div class="text-[10px] text-slate-500">Antes: ${z.prev.cuaja.toFixed(1)}%</div>` : '';
        const cuajaColor = m.cuaja === null ? 'text-slate-400' : (m.cuaja >= 10 ? 'text-emerald-700' : (m.cuaja >= 8 ? 'text-amber-700' : 'text-red-700'));

        let calibreTxt = '-';
        if (m.f1 !== null || m.f3 !== null) {
            calibreTxt = `<b>${m.f1 !== null ? m.f1.toFixed(1) : '-'} / ${m.f3 !== null ? m.f3.toFixed(1) : '-'} mm</b>`;
        }
        const cargaTxt = m.frGt3 !== null ? `<div class="text-[10px] text-slate-600">Prom. ${Math.round(m.frGt3)} fr. >3 cm</div>` : '';

        let humBadge = '<span class="text-slate-400">-</span>';
        if (m.hum !== null) {
            const hLabel = m.hum > 50 ? '(Exceso alto)' : (m.hum > 35 ? '(Sobre rango)' : (m.hum < 20 ? '(Bajo)' : '(Óptimo)'));
            const hCol = m.hum > 50 ? 'text-red-700' : (m.hum > 35 ? 'text-amber-700' : 'text-emerald-700');
            humBadge = `<b class="${hCol}">${m.hum.toFixed(1)}%</b><div class="text-[10px] ${hCol}">${hLabel}</div>`;
        }

        const npkLine = `N:${m.nit !== null ? Math.round(m.nit) : '-'} / P:${m.fos !== null ? Math.round(m.fos) : '-'} / K:${m.pot !== null ? Math.round(m.pot) : '-'}`;
        const ceLine = m.ce !== null ? `CE: ${Math.round(m.ce)} µS/cm` : 'CE: -';
        const phLine = m.ph !== null ? `pH: ${m.ph.toFixed(2)}` : 'pH: -';

        if (m.extremeNote) {
            const en = m.extremeNote;
            extremeNotes.push(`En <b>${z.zone.name}</b> (${execFmtDateShort(z.latestDate)}), ${en.treeTxt} registró un pico extremo de CE (${Math.round(en.ceVal)} µS/cm${en.humVal ? `, humedad ${en.humVal.toFixed(1)}%` : ''}${en.nVal ? `, N: ${Math.round(en.nVal)}` : ''}), elevando el promedio del lote.`);
        }

        return `
            <tr class="border-b border-slate-200 align-top">
                <td class="p-2 font-bold text-slate-800">${z.zone.name}<div class="text-[10px] font-normal text-slate-500">(${execFmtDateShort(z.latestDate)}, n=${m.n})</div></td>
                <td class="p-2"><b class="${cuajaColor}">${m.cuaja !== null ? m.cuaja.toFixed(1) + '%' : '-'}</b>${prevCuajaTxt}</td>
                <td class="p-2">${calibreTxt}${cargaTxt}</td>
                <td class="p-2">${humBadge}</td>
                <td class="p-2 text-[11px]"><div><b>${npkLine}</b></div><div>${ceLine}</div><div class="text-slate-600">${phLine}</div></td>
                <td class="p-2 text-[11px]">${execFormatRootSummary(m)}</td>
                <td class="p-2 text-[11px]">${execFormatSanidadCell(m)}</td>
            </tr>`;
    }).join('');

    // --- SECCIÓN 2: DIAGNÓSTICO POR CAMPO ---
    const diagBlocks = zoneSummaries.map(z => {
        const m = z.latest;
        const risk = execEvaluateRisk(z);
        let headline = 'Estado equilibrado';
        if (m.cuaja !== null && m.cuaja >= 10 && m.hum !== null && m.hum <= 45 && risk.level === 'Riesgo Bajo') headline = 'Lote equilibrado y referente productivo';
        else if (m.cuaja !== null && m.cuaja >= 10 && ((m.hum !== null && m.hum > 50) || (m.ce !== null && m.ce >= 800))) headline = 'Gran carga de fruta, pero alerta por exceso de agua/sales';
        else if (m.sanidad.some(s => s.lv3 > 0)) headline = 'Atención prioritaria por foco sanitario severo';
        else if (m.hum !== null && m.hum > 50) headline = 'Persistencia de sobrerriego y vigilancia técnica';
        else if (m.pot !== null && m.pot < 60) headline = 'Buen avance frutal, pero suelo agotado en P y K';

        const parts = [];
        if (m.cuaja !== null) {
            const delta = z.prev && z.prev.cuaja !== null ? ` (frente a ${z.prev.cuaja.toFixed(1)}% en el corte previo)` : '';
            parts.push(`Al ${execFmtDateShort(z.latestDate)} registra <b>${m.cuaja.toFixed(1)}% de cuaja</b>${delta}`);
        }
        if (m.f1 !== null || m.f3 !== null) {
            parts.push(`con calibres promedio de ${m.f1 !== null ? m.f1.toFixed(1) + ' mm en 1ra flor' : ''}${m.f1 !== null && m.f3 !== null ? ' y ' : ''}${m.f3 !== null ? m.f3.toFixed(1) + ' mm en 3ra flor' : ''}${m.frGt3 !== null ? ` (prom. ${Math.round(m.frGt3)} frutos >3 cm por árbol)` : ''}`);
        }
        let para = parts.join(' ') + '. ';

        if (m.hum !== null) {
            if (m.hum > 50) para += `La humedad de suelo permanece elevada en <b>${m.hum.toFixed(1)}%</b> (sobrerriego frente a la meta de 20%–35%), lo que puede limitar la oxigenación radicular. `;
            else if (m.hum > 35) para += `La humedad promedio está ligeramente sobre rango (<b>${m.hum.toFixed(1)}%</b>). `;
            else para += `La humedad de suelo se encuentra dentro del rango técnico (<b>${m.hum.toFixed(1)}%</b>). `;
        }

        if (m.nit !== null || m.fos !== null || m.pot !== null) {
            const nutNotes = [];
            if (m.nit !== null && m.nit > 40) nutNotes.push(`Nitrógeno alto (${Math.round(m.nit)})`);
            if (m.fos !== null && m.fos < 20) nutNotes.push(`Fósforo bajo (${Math.round(m.fos)})`);
            if (m.pot !== null && m.pot < 150) nutNotes.push(`Potasio bajo (${Math.round(m.pot)})`);
            if (m.ce !== null && m.ce >= 800) nutNotes.push(`Conductividad elevada (${Math.round(m.ce)} µS/cm)`);
            if (nutNotes.length > 0) para += `En suelo destaca: ${nutNotes.join(', ')}. `;
        }

        para += `Actividad radicular presente en el <b>${Math.round(m.rootPct)}%</b> de árboles evaluados. `;

        if (m.sanidad.length > 0) {
            const sanList = m.sanidad.slice(0, 3).map(s =>
                `${s.name} (${s.count}/${s.total}${s.lv3 > 0 ? ', incluye foco severo ≥5 puntos' : ', nivel inicial ≥1 punto'})`
            ).join(', ');
            para += `En sanidad se detectó: ${sanList}.`;
        } else {
            para += `Sin incidencias sanitarias registradas en esta jornada.`;
        }

        return `
            <div class="mb-3 p-3 rounded-lg bg-slate-50 border-l-4 border-emerald-600 print-avoid-break">
                <h4 class="font-black text-emerald-900 text-sm mb-1">${z.zone.name} — ${headline}</h4>
                <p class="text-xs text-slate-700 leading-relaxed">${para}</p>
            </div>`;
    }).join('');

    // --- SECCIÓN 3: RIESGO COMERCIAL ---
    const riskBlocks = zoneSummaries.map(z => {
        const risk = execEvaluateRisk(z);
        const detail = risk.reasons.length > 0
            ? `Factores clave a vigilar: ${risk.reasons.join(', ')}.`
            : 'Encaminado a cumplir con holgura su volumen y calibre objetivo manteniendo el programa actual.';
        return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg border bg-white mb-2 print-avoid-break">
                <div>
                    <span class="font-black text-slate-800 text-xs">${z.zone.name}:</span>
                    <span class="text-xs text-slate-600 ml-1">${detail}</span>
                </div>
                <span class="text-[11px] font-black px-2.5 py-1 rounded-full border shrink-0 text-center ${risk.badge}">${risk.level}</span>
            </div>`;
    }).join('');

    // --- SECCIÓN 4: PLAN DE ACCIÓN PRIORITARIO ---
    const actions = [];
    if (overIrrigated.length > 0 || highCeZones.length > 0) {
        const irrList = overIrrigated.map(z => `${z.zone.name} (${z.latest.hum.toFixed(1)}%)`).join(', ');
        const ceExtra = highCeZones.length > 0 ? ` Revisar uniformidad de fertirriego y válvulas en ${highCeZones.map(z => z.zone.name).join(', ')} por picos de conductividad.` : '';
        actions.push(`<b>Corregir sobrerriego y vigilar salinidad (Inmediato):</b> Reducir láminas de riego en ${irrList || 'los sectores húmedos'} hasta llevar el suelo al rango objetivo de 20%–35%.${ceExtra}`);
    }
    const highNZones = zoneSummaries.filter(z => z.latest.nit !== null && z.latest.nit > 40);
    if (highNZones.length > 0 || lowPKZones.length > 0) {
        const nTxt = highNZones.length > 0 ? `Frenar aportes excesivos de Nitrógeno en ${highNZones.map(z => `${z.zone.name} (${Math.round(z.latest.nit)})`).join(', ')}. ` : '';
        const pkTxt = lowPKZones.length > 0 ? `Reforzar Potasio (K) y Fósforo (P) en ${lowPKZones.map(z => `${z.zone.name} (P:${z.latest.fos !== null ? Math.round(z.latest.fos) : '-'}, K:${z.latest.pot !== null ? Math.round(z.latest.pot) : '-'})`).join(', ')} para sostener el llenado de fruta.` : '';
        actions.push(`<b>Ajuste nutricional NPK (Prioridad Alta):</b> ${nTxt}${pkTxt}`);
    }
    const sanActions = [];
    zoneSummaries.forEach(z => {
        const sev = z.latest.sanidad.find(s => s.lv3 > 0);
        if (sev) sanActions.push(`${z.zone.name}: intervención inmediata en foco severo de ${sev.name} (≥5 puntos infectados).`);
        else {
            const highInc = z.latest.sanidad.find(s => s.pct >= 75 && !execNormText(s.name).includes('lasiodiplodia'));
            if (highInc) sanActions.push(`${z.zone.name}: control preventivo dirigido de ${highInc.name} (${Math.round(highInc.pct)}% de incidencia).`);
        }
    });
    if (sanActions.length > 0) {
        actions.push(`<b>Intervención sanitaria focalizada (Esta semana):</b> ${sanActions.join(' ')}`);
    }
    const smallSampleZones = zoneSummaries.filter(z => z.latest.n < 4);
    actions.push(`<b>Estándar de monitoreo continuo:</b> Mantener evaluaciones semanales de al menos 4 a 5 árboles referenciales por campo${smallSampleZones.length > 0 ? ` (ampliar muestra en ${smallSampleZones.map(z => `${z.zone.name} [n=${z.latest.n}]`).join(', ')})` : ''} para asegurar trazabilidad gerencial.`);

    const actionsHTML = actions.map((a, idx) => `<li class="text-xs text-slate-700 leading-relaxed mb-2"><span class="font-black text-emerald-800">${idx + 1}.</span> ${a}</li>`).join('');

    // --- RENDERIZAR DOCUMENTO GERENCIAL COMPLETO ---
    container.innerHTML = `
        <div class="exec-sheet bg-white text-slate-800 p-4 sm:p-6 rounded-lg">
            <!-- Encabezado -->
            <div class="border-b-4 border-emerald-700 pb-3 mb-4 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-2">
                <div>
                    <p class="text-[11px] font-black tracking-widest text-emerald-700 uppercase">AGRISCOUT • INFORME TÉCNICO GERENCIAL (${varietyName})</p>
                    <h1 class="text-2xl font-black text-slate-900 leading-tight">Evolución de Cuaja, Calibre, Suelo y Sanidad</h1>
                    <p class="text-xs text-slate-500 mt-1"><b>Alcance:</b> ${scopeNames} | <b>Emisión:</b> ${emissionDate} | <b>Corte más reciente:</b> ${execFmtDateShort(latestGlobalDate)}</p>
                </div>
            </div>

            <!-- Resumen Ejecutivo -->
            <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 mb-5 print-avoid-break">
                <p class="text-xs text-slate-800 leading-relaxed"><b class="text-emerald-900 uppercase">Resumen Ejecutivo:</b> ${execSummaryText}</p>
            </div>

            <!-- Guía Rápida de Lectura -->
            <div class="mb-5 print-avoid-break">
                <h3 class="text-xs font-black uppercase text-slate-600 mb-2 tracking-wider">Guía Rápida de Lectura (Escalas de Campo)</h3>
                <div class="overflow-x-auto">
                    <table class="w-full text-[11px] border border-slate-200">
                        <thead class="bg-slate-800 text-white">
                            <tr>
                                <th class="p-2 text-left">Indicador</th>
                                <th class="p-2 text-left">Nivel 1 (Inicial / Regular)</th>
                                <th class="p-2 text-left">Nivel 2 (Moderado / Bueno)</th>
                                <th class="p-2 text-left">Nivel 3 (Alto / Severo)</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr class="border-b border-slate-200 bg-white">
                                <td class="p-2 font-bold">Raíces Blancas Activas</td>
                                <td class="p-2"><b>2/4 con raíces</b> (presencia parcial)</td>
                                <td class="p-2"><b>3/4 con raíces</b> (buena actividad)</td>
                                <td class="p-2"><b>4/4 con raíces</b> (cobertura óptima)</td>
                            </tr>
                            <tr class="bg-slate-50">
                                <td class="p-2 font-bold">Sanidad (Plagas / Hongos)</td>
                                <td class="p-2"><b>Al menos 1 punto</b> (vigilancia preventiva)</td>
                                <td class="p-2"><b>Al menos 3 puntos</b> (control dirigido)</td>
                                <td class="p-2"><b>Al menos 5 puntos</b> (intervención inmediata)</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 1. Matriz Integrada -->
            <div class="mb-5 print-avoid-break">
                <h2 class="text-base font-black text-emerald-900 border-b-2 border-emerald-500 pb-1 mb-2">1. Matriz Integrada por Campo (Último Corte Disponible)</h2>
                <div class="overflow-x-auto">
                    <table class="w-full text-[11px] border border-slate-300">
                        <thead class="bg-emerald-800 text-white">
                            <tr>
                                <th class="p-2 text-left">Campo</th>
                                <th class="p-2 text-left">Cuaja (Meta 10–20%)</th>
                                <th class="p-2 text-left">Calibre y Carga (1ra / 3ra Flor)</th>
                                <th class="p-2 text-left">Humedad (20–35%)</th>
                                <th class="p-2 text-left">Suelo NPK / CE / pH</th>
                                <th class="p-2 text-left">Raíces Blancas</th>
                                <th class="p-2 text-left">Sanidad Detectada</th>
                            </tr>
                        </thead>
                        <tbody>${matrixRows}</tbody>
                    </table>
                </div>
                ${extremeNotes.length > 0 ? `<div class="mt-2 p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900"><b>*Nota de campo:</b> ${extremeNotes.join(' ')}</div>` : ''}
            </div>

            <!-- Figura 1 -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5 print-avoid-break">
                <div class="border rounded-lg p-3 bg-white">
                    <h4 class="text-xs font-black text-center text-slate-700 mb-2">Evolución de Cuaja Promedio (%)</h4>
                    <div class="relative h-56"><canvas id="execChartCuaja"></canvas></div>
                </div>
                <div class="border rounded-lg p-3 bg-white">
                    <h4 class="text-xs font-black text-center text-slate-700 mb-2">Carga Frutal Promedio por Árbol (Último Corte)</h4>
                    <div class="relative h-56"><canvas id="execChartCarga"></canvas></div>
                </div>
            </div>

            <!-- 2. Diagnóstico por Campo -->
            <div class="mb-5">
                <h2 class="text-base font-black text-emerald-900 border-b-2 border-emerald-500 pb-1 mb-3">2. Diagnóstico por Campo: Qué Está Pasando en el Fundo</h2>
                ${diagBlocks}
            </div>

            <!-- Figura 2 -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5 print-avoid-break">
                <div class="border rounded-lg p-3 bg-white">
                    <h4 class="text-xs font-black text-center text-slate-700 mb-2">Humedad de Suelo (%) vs. Rango Óptimo (20%–35%)</h4>
                    <div class="relative h-56"><canvas id="execChartHumedad"></canvas></div>
                </div>
                <div class="border rounded-lg p-3 bg-white">
                    <h4 class="text-xs font-black text-center text-slate-700 mb-2">Salud Radicular por Campo (% de Árboles)</h4>
                    <div class="relative h-56"><canvas id="execChartRaices"></canvas></div>
                </div>
            </div>

            <!-- 3. Nivel de Riesgo Comercial -->
            <div class="mb-5 print-avoid-break">
                <h2 class="text-base font-black text-emerald-900 border-b-2 border-emerald-500 pb-1 mb-2">3. Evaluación de Riesgo Comercial por Campo</h2>
                ${riskBlocks}
            </div>

            <!-- 4. Plan de Acción -->
            <div class="p-4 rounded-lg bg-slate-50 border border-slate-200 print-avoid-break">
                <h2 class="text-base font-black text-emerald-900 border-b-2 border-emerald-500 pb-1 mb-3">4. Plan de Acción Gerencial Prioritario (Próximos 7 a 15 Días)</h2>
                <ol class="list-none pl-0">${actionsHTML}</ol>
            </div>
        </div>
    `;

    // Renderizar los 4 gráficos (animation: false para exportación limpia a PDF)
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#dc2626', '#0891b2'];
    const zoneLabels = zoneSummaries.map(z => `${z.zone.name} (${execFmtDateShort(z.latestDate)})`);

    // 1) Evolución de Cuaja
    const ctxCuaja = document.getElementById('execChartCuaja')?.getContext('2d');
    if (ctxCuaja) {
        const datasets = zoneSummaries.map((z, idx) => ({
            label: z.zone.name,
            data: recentDates.map(d => z.cuajaHistory[d] !== undefined && z.cuajaHistory[d] !== null ? parseFloat(z.cuajaHistory[d].toFixed(1)) : null),
            borderColor: palette[idx % palette.length],
            backgroundColor: palette[idx % palette.length],
            borderWidth: 2.5,
            spanGaps: true,
            tension: 0.25,
            pointRadius: 4
        }));
        datasets.push({
            label: 'Meta mínima (10%)',
            data: recentDates.map(() => 10),
            borderColor: '#059669',
            borderDash: [5, 5],
            borderWidth: 1.5,
            pointRadius: 0
        });
        execCharts.cuaja = new Chart(ctxCuaja, {
            type: 'line',
            data: { labels: recentDates.map(execFmtDateShort), datasets },
            options: {
                animation: false, responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
                scales: { y: { beginAtZero: true } }
            }
        });
    }

    // 2) Carga Frutal (>3 cm y <3 cm)
    const ctxCarga = document.getElementById('execChartCarga')?.getContext('2d');
    if (ctxCarga) {
        execCharts.carga = new Chart(ctxCarga, {
            type: 'bar',
            data: {
                labels: zoneLabels,
                datasets: [
                    { label: 'Frutos > 3 cm', data: zoneSummaries.map(z => z.latest.frGt3 !== null ? Math.round(z.latest.frGt3) : 0), backgroundColor: '#0f766e' },
                    { label: 'Frutos < 3 cm', data: zoneSummaries.map(z => z.latest.frLt3 !== null ? Math.round(z.latest.frLt3) : 0), backgroundColor: '#f59e0b' }
                ]
            },
            options: {
                animation: false, responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } },
                scales: { x: { stacked: true, ticks: { font: { size: 9 } } }, y: { stacked: true, beginAtZero: true } }
            }
        });
    }

    // 3) Humedad de Suelo
    const ctxHum = document.getElementById('execChartHumedad')?.getContext('2d');
    if (ctxHum) {
        const humVals = zoneSummaries.map(z => z.latest.hum !== null ? parseFloat(z.latest.hum.toFixed(1)) : 0);
        execCharts.humedad = new Chart(ctxHum, {
            type: 'bar',
            data: {
                labels: zoneLabels,
                datasets: [{
                    label: 'Humedad (%)',
                    data: humVals,
                    backgroundColor: humVals.map(v => v > 50 ? '#dc2626' : (v > 35 ? '#d97706' : '#059669'))
                }]
            },
            options: {
                animation: false, responsive: true, maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { x: { ticks: { font: { size: 9 } } }, y: { beginAtZero: true, max: 75 } }
            }
        });
    }

    // 4) Salud Radicular (Apilada 100%)
    const ctxRaices = document.getElementById('execChartRaices')?.getContext('2d');
    if (ctxRaices) {
        const pctArr = (lv) => zoneSummaries.map(z => z.latest.n > 0 ? Math.round((z.latest.rootDist[lv] / z.latest.n) * 100) : 0);
        execCharts.raices = new Chart(ctxRaices, {
            type: 'bar',
            data: {
                labels: zoneLabels,
                datasets: [
                    { label: '4/4 Óptimo', data: pctArr(3), backgroundColor: '#047857' },
                    { label: '3/4 Bueno', data: pctArr(2), backgroundColor: '#34d399' },
                    { label: '2/4 Regular', data: pctArr(1), backgroundColor: '#fbbf24' },
                    { label: '0/4 Sin raíces', data: pctArr(0), backgroundColor: '#ef4444' }
                ]
            },
            options: {
                animation: false, responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 9 } } } },
                scales: { x: { stacked: true, ticks: { font: { size: 9 } } }, y: { stacked: true, beginAtZero: true, max: 100 } }
            }
        });
    }
}

function exportExecutivePDF() {
    const sheet = document.getElementById('execReportSheet');
    if (!sheet || !sheet.querySelector('.exec-sheet')) {
        return showToast("Genera primero el informe gerencial");
    }
    showToast("Generando Informe Técnico Gerencial en PDF...");

    const dateStr = new Date().toISOString().split('T')[0];
    const opt = {
        margin: [10, 10, 12, 10],
        filename: `AgriScout_Informe_Gerencial_${dateStr}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
    };

    html2pdf().set(opt).from(sheet.querySelector('.exec-sheet')).save().then(() => {
        showToast("✅ Informe Gerencial PDF descargado");
    }).catch(err => {
        console.error(err);
        showToast("Error al exportar PDF");
    });
}