(() => {
  'use strict';

  const UF_LIST = [
    { code: '11', sigla: 'RO', name: 'Rondônia' },
    { code: '12', sigla: 'AC', name: 'Acre' },
    { code: '13', sigla: 'AM', name: 'Amazonas' },
    { code: '14', sigla: 'RR', name: 'Roraima' },
    { code: '15', sigla: 'PA', name: 'Pará' },
    { code: '16', sigla: 'AP', name: 'Amapá' },
    { code: '17', sigla: 'TO', name: 'Tocantins' },
    { code: '21', sigla: 'MA', name: 'Maranhão' },
    { code: '22', sigla: 'PI', name: 'Piauí' },
    { code: '23', sigla: 'CE', name: 'Ceará' },
    { code: '24', sigla: 'RN', name: 'Rio Grande do Norte' },
    { code: '25', sigla: 'PB', name: 'Paraíba' },
    { code: '26', sigla: 'PE', name: 'Pernambuco' },
    { code: '27', sigla: 'AL', name: 'Alagoas' },
    { code: '28', sigla: 'SE', name: 'Sergipe' },
    { code: '29', sigla: 'BA', name: 'Bahia' },
    { code: '31', sigla: 'MG', name: 'Minas Gerais' },
    { code: '32', sigla: 'ES', name: 'Espírito Santo' },
    { code: '33', sigla: 'RJ', name: 'Rio de Janeiro' },
    { code: '35', sigla: 'SP', name: 'São Paulo' },
    { code: '41', sigla: 'PR', name: 'Paraná' },
    { code: '42', sigla: 'SC', name: 'Santa Catarina' },
    { code: '43', sigla: 'RS', name: 'Rio Grande do Sul' },
    { code: '50', sigla: 'MS', name: 'Mato Grosso do Sul' },
    { code: '51', sigla: 'MT', name: 'Mato Grosso' },
    { code: '52', sigla: 'GO', name: 'Goiás' },
    { code: '53', sigla: 'DF', name: 'Distrito Federal' }
  ];

  // Principais cidades por estado (adicione ou remova como quiser)
  const QUICK_PICKS_BY_UF = {
    '31': [
      'Belo Horizonte',
      'Uberlândia',
      'Contagem',
      'Juiz de Fora',
      'Betim',
      'Montes Claros',
      'Ribeirão das Neves',
      'Uberaba'
    ],
    '35': [
      'São Paulo',
      'Guarulhos',
      'Campinas',
      'São Bernardo do Campo',
      'Santo André',
      'Ribeirão Preto',
      'Osasco',
      'Sorocaba'
    ],
    '33': [
      'Rio de Janeiro',
      'São Gonçalo',
      'Duque de Caxias',
      'Nova Iguaçu',
      'Niterói',
      'Campos dos Goytacazes'
    ],
    '29': [
      'Salvador',
      'Feira de Santana',
      'Vitória da Conquista',
      'Camaçari',
      'Juazeiro',
      'Ilhéus'
    ]
  };

  const QUICK_PICKS_BRAZIL = ['SP', 'RJ', 'MG', 'BA', 'PR', 'RS', 'PE', 'CE'];

  const PALETTE = [
    '#1570ef',
    '#12b76a',
    '#f79009',
    '#d92d20',
    '#7f56d9',
    '#06aed4',
    '#e31b54',
    '#667085'
  ];

  const UNCOUNTED_COLOR = '#263042';

  const geoCache = new Map();
  const namesCache = new Map();
  let activeState = null;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  const normalizeText = value => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function ufNameByCode(code) {
    const found = UF_LIST.find(u => String(u.code) === String(code));
    return found ? `${found.name} (${found.sigla})` : '';
  }

  function getIbgeUrl(settings) {
    const scope = settings?.map_scope || 'brazil_states';
    const stateCode = String(settings?.state_code || '').trim();
    const muniCode = String(settings?.municipality_code || '').trim();

    if (scope === 'brazil_states' || scope === 'president') {
      return {
        url: 'https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR?intrarregiao=UF&qualidade=minima&formato=application/vnd.geo+json',
        namesUrl: null,
        label: 'Brasil — Estados (UF · IBGE)',
        mode: 'brazil',
        stateCode: '',
        supported: true
      };
    }

    if (scope === 'state_municipalities' || scope === 'governor') {
      if (!stateCode) {
        return { supported: false, reason: 'Selecione o estado (UF) nas configurações da transmissão para carregar os municípios do IBGE.' };
      }
      const ufLabel = ufNameByCode(stateCode) || `Estado ${stateCode}`;
      return {
        url: `https://servicodados.ibge.gov.br/api/v3/malhas/estados/${encodeURIComponent(stateCode)}?intrarregiao=municipio&qualidade=minima&formato=application/vnd.geo+json`,
        namesUrl: `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${encodeURIComponent(stateCode)}/municipios`,
        label: `${ufLabel} — Municípios (IBGE)`,
        mode: 'state',
        stateCode,
        supported: true
      };
    }

    if (scope === 'municipality' || scope === 'municipal') {
      if (!muniCode) {
        return { supported: false, reason: 'Informe o código IBGE do município para exibir a malha municipal.' };
      }
      return {
        url: `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${encodeURIComponent(muniCode)}?formato=application/vnd.geo+json`,
        namesUrl: null,
        label: `Município ${muniCode} (IBGE)`,
        mode: 'municipality',
        stateCode: '',
        supported: true
      };
    }

    return {
      supported: false,
      reason: 'Não há divisão territorial oficial do IBGE configurada para este tipo de eleição.'
    };
  }

  async function fetchJsonCached(url, cacheMap, prefix) {
    if (cacheMap.has(url)) return cacheMap.get(url);

    const storageKey = prefix + hash32(url);
    try {
      const cached = sessionStorage.getItem(storageKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        cacheMap.set(url, parsed);
        return parsed;
      }
    } catch {}

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Falha ao consultar API do IBGE (HTTP ${resp.status}).`);
    }

    const data = await resp.json();
    cacheMap.set(url, data);

    try {
      sessionStorage.setItem(storageKey, JSON.stringify(data));
    } catch {}

    return data;
  }

  async function fetchMunicipalityNames(namesUrl) {
    const map = new Map();
    if (!namesUrl) return map;
    try {
      const list = await fetchJsonCached(namesUrl, namesCache, 'sesg_ibge_names_');
      if (Array.isArray(list)) {
        list.forEach(item => {
          if (item?.id && item?.nome) {
            map.set(String(item.id), String(item.nome));
          }
        });
      }
    } catch {}
    return map;
  }

  function extractFeatures(geojson) {
    if (!geojson) return [];
    if (geojson.type === 'FeatureCollection' && Array.isArray(geojson.features)) {
      return geojson.features;
    }
    if (geojson.type === 'Feature' && geojson.geometry) {
      return [geojson];
    }
    return [];
  }

  function computeBounds(features) {
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;

    const visitCoords = coords => {
      if (!Array.isArray(coords)) return;
      if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
        const [lon, lat] = coords;
        if (lon < minLon) minLon = lon;
        if (lat < minLat) minLat = lat;
        if (lon > maxLon) maxLon = lon;
        if (lat > maxLat) maxLat = lat;
        return;
      }
      for (let i = 0; i < coords.length; i++) visitCoords(coords[i]);
    };

    for (const f of features) visitCoords(f.geometry?.coordinates);

    if (!isFinite(minLon)) {
      return { minLon: -74, minLat: -34, maxLon: -34, maxLat: 6 };
    }
    return { minLon, minLat, maxLon, maxLat };
  }

  function geometryToPath(geometry, project) {
    if (!geometry) return '';
    const { type, coordinates } = geometry;

    const ringToD = ring => {
      if (!Array.isArray(ring) || !ring.length) return '';
      return ring.map((pt, idx) => {
        const [x, y] = project(pt[0], pt[1]);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ') + ' Z';
    };

    if (type === 'Polygon') {
      return coordinates.map(ringToD).join(' ');
    }
    if (type === 'MultiPolygon') {
      return coordinates.map(poly => poly.map(ringToD).join(' ')).join(' ');
    }
    return '';
  }

  function buildAssignments(features, candidates, settings, office, muniNames) {
    const saved = settings?.territory_assignments && typeof settings.territory_assignments === 'object'
      ? settings.territory_assignments
      : null;

    const officeSaved = saved?.[office.id] || saved?.[office.name] || null;
    const sumCandVotes = candidates.reduce((acc, c) => acc + Number(c.votes || 0), 0);
    const totalVotes = Math.max(1, Number(office.total || 0) - Number(office.blank || 0) - Number(office.null || 0));
    const denom = sumCandVotes > 0 ? sumCandVotes : totalVotes;

    const weights = candidates.map((c, idx) => ({
      id: String(c.id),
      number: c.number,
      name: c.name,
      party: c.party || 'Sem partido',
      color: PALETTE[idx % PALETTE.length],
      share: denom > 0 ? Number(c.votes || 0) / denom : 0
    }));

    if (!weights.length) return { assignments: new Map(), weights: [], revealOrder: [] };

    const scored = features.map((feat, i) => {
      const props = feat.properties || {};
      const territoryId = String(
        props.codarea || props.CD_MUN || props.CD_UF || props.id || feat.id || `area_${i}`
      );
      const rawName = props.nome || props.NM_MUN || props.NM_UF || muniNames?.get(territoryId);
      const name = String(rawName || ufNameByCode(territoryId) || `Área ${territoryId}`);
      const key = `${settings?.election_id || ''}:${office.id}:${territoryId}`;
      const score = hash32(key);
      const revealScore = hash32('reveal:' + key);
      return { territoryId, name, score, revealScore, feat };
    });

    const assignments = new Map();

    if (officeSaved && typeof officeSaved === 'object') {
      for (const item of scored) {
        const assignedId = officeSaved[item.territoryId];
        const match = weights.find(w => w.id === String(assignedId));
        if (match) assignments.set(item.territoryId, match);
      }
    }

    const unassigned = scored
      .filter(item => !assignments.has(item.territoryId))
      .sort((a, b) => a.score - b.score);

    if (unassigned.length) {
      let cursor = 0;
      for (const w of weights) {
        const count = Math.round(w.share * unassigned.length);
        for (let k = 0; k < count && cursor < unassigned.length; k++, cursor++) {
          assignments.set(unassigned[cursor].territoryId, w);
        }
      }
      const leader = weights[0];
      while (cursor < unassigned.length) {
        assignments.set(unassigned[cursor].territoryId, leader);
        cursor++;
      }
    }

    const revealOrder = [...scored]
      .sort((a, b) => a.revealScore - b.revealScore)
      .map(s => s.territoryId);

    return { assignments, weights, revealOrder };
  }

  function simulateLocalBreakdown(electionId, officeId, territoryId, leader, weights) {
    if (!weights.length) return [];

    const raws = weights.map(w => {
      const h = hash32(`${electionId || ''}:${officeId}:${territoryId}:${w.id}`);
      const noise = 0.65 + (h % 70) / 100;
      const base = Math.max(0.05, w.share || (1 / weights.length));
      return { ...w, raw: base * noise };
    });

    const leaderEntry = raws.find(r => r.id === leader.id);
    const maxOther = raws
      .filter(r => r.id !== leader.id)
      .reduce((m, r) => Math.max(m, r.raw), 0);

    if (leaderEntry && leaderEntry.raw <= maxOther) {
      const boost = 1.08 + ((hash32(`boost:${territoryId}:${leader.id}`) % 25) / 100);
      leaderEntry.raw = maxOther * boost;
    }

    const sum = raws.reduce((acc, r) => acc + r.raw, 0) || 1;
    const rows = raws
      .map(r => ({
        id: r.id,
        number: r.number,
        name: r.name,
        party: r.party,
        color: r.color,
        pct: (r.raw / sum) * 100
      }))
      .sort((a, b) => b.pct - a.pct);

    const rounded = rows.map(r => Math.floor(r.pct * 10) / 10);
    const diff = Math.round((100 - rounded.reduce((a, b) => a + b, 0)) * 10) / 10;
    if (rounded.length) rounded[0] = Math.max(0, Math.round((rounded[0] + diff) * 10) / 10);

    return rows.map((r, i) => ({
      ...r,
      pctText: rounded[i].toFixed(1) + '%'
    }));
  }

  function updateProgress(progress) {
    if (!activeState) return;
    const p = Math.max(0, Math.min(1, Number(progress || 0)));
    const total = activeState.revealOrder.length;
    const targetCount = Math.floor(total * p);

    const tally = activeState.tally;
    while (activeState.revealedCount < targetCount) {
      const id = activeState.revealOrder[activeState.revealedCount];
      const w = activeState.assignments.get(id) || activeState.weights[0];
      const el = activeState.pathEls.get(id);
      if (el && w) {
        el.setAttribute('fill', w.color);
        tally.set(w.id, (tally.get(w.id) || 0) + 1);
      }
      activeState.revealedCount++;
    }

    const legendEl = activeState.legendEl;
    if (legendEl) {
      const counted = activeState.revealedCount || 0;
      legendEl.innerHTML = activeState.weights.map(w => {
        const count = tally.get(w.id) || 0;
        const areaPct = counted ? ((count / counted) * 100).toFixed(0) : '0';
        return `
          <div class="map-legend-item">
            <span class="map-swatch" style="background:${w.color}"></span>
            <span>${esc(w.number)} · ${esc(w.name)} <small style="opacity:.75;">(${count} · ${areaPct}%)</small></span>
          </div>
        `;
      }).join('');
    }
  }

  function buildQuickPicks(cfg, searchableList) {
    const wanted = cfg.mode === 'brazil'
      ? QUICK_PICKS_BRAZIL
      : (QUICK_PICKS_BY_UF[cfg.stateCode] || []);

    if (!wanted.length) return [];

    const picks = [];
    wanted.forEach(label => {
      const norm = normalizeText(label);
      const found = searchableList.find(item =>
        item.normName === norm || item.normName.includes(`(${norm})`) || item.normName.includes(norm)
      );
      if (found && !picks.some(p => p.territoryId === found.territoryId)) {
        picks.push({ label, territoryId: found.territoryId });
      }
    });
    return picks;
  }

  async function renderBroadcastMap(container, settings, office, electionId) {
    activeState = null;
    if (!container) return;

    if (!settings || settings.map_enabled === false) {
      container.innerHTML = '';
      container.classList.add('hidden');
      return;
    }

    container.classList.remove('hidden');

    const cfg = getIbgeUrl({ ...settings, election_id: electionId });
    if (!cfg.supported) {
      container.innerHTML = `
        <div class="map-card">
          <div class="map-disclaimer">REPRESENTAÇÃO TERRITORIAL ILUSTRATIVA — DISTRIBUIÇÃO SIMULADA. NÃO REPRESENTA A LOCALIZAÇÃO REAL DOS VOTOS.</div>
          <p class="map-fallback">${esc(cfg.reason)}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="map-card">
        <div class="map-disclaimer">REPRESENTAÇÃO TERRITORIAL ILUSTRATIVA — DISTRIBUIÇÃO SIMULADA. NÃO REPRESENTA A LOCALIZAÇÃO REAL DOS VOTOS.</div>
        <p class="map-fallback">Carregando malha oficial do IBGE (${esc(cfg.label)})...</p>
      </div>
    `;

    try {
      const [geojson, muniNames] = await Promise.all([
        fetchJsonCached(cfg.url, geoCache, 'sesg_ibge_v2_'),
        fetchMunicipalityNames(cfg.namesUrl)
      ]);
      const features = extractFeatures(geojson);
      if (!features.length) {
        throw new Error('Malha geográfica vazia retornada pelo IBGE.');
      }

      const bounds = computeBounds(features);
      const width = 640;
      const height = 440;
      const pad = 16;
      const spanLon = Math.max(0.0001, bounds.maxLon - bounds.minLon);
      const spanLat = Math.max(0.0001, bounds.maxLat - bounds.minLat);
      const scale = Math.min((width - pad * 2) / spanLon, (height - pad * 2) / spanLat);

      const project = (lon, lat) => [
        pad + (lon - bounds.minLon) * scale,
        height - pad - (lat - bounds.minLat) * scale
      ];

      const { assignments, weights, revealOrder } = buildAssignments(
        features,
        office.candidates || [],
        { ...settings, election_id: electionId },
        office,
        muniNames
      );

      const metaById = new Map();
      const strokeW = features.length > 200 ? '0.25' : '0.6';

      const pathsSvg = features.map((feat, i) => {
        const props = feat.properties || {};
        const territoryId = String(
          props.codarea || props.CD_MUN || props.CD_UF || props.id || feat.id || `area_${i}`
        );
        const rawName = props.nome || props.NM_MUN || props.NM_UF || muniNames.get(territoryId);
        const name = String(rawName || ufNameByCode(territoryId) || `Área ${territoryId}`);
        const d = geometryToPath(feat.geometry, project);
        if (!d) return '';
        const w = assignments.get(territoryId) || weights[0];
        metaById.set(territoryId, { territoryId, name, normName: normalizeText(name), leader: w });

        return `<path d="${d}" fill="${UNCOUNTED_COLOR}" stroke="#101827" stroke-width="${strokeW}" style="cursor:pointer;transition:fill .35s ease,opacity .15s;" data-territory="${esc(territoryId)}"><title>${esc(name)} — clique para ver percentuais simulados</title></path>`;
      }).join('');

      const searchableList = [...metaById.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      const quickPicks = buildQuickPicks(cfg, searchableList);

      const quickPicksHtml = quickPicks.length
        ? `
          <div id="mapQuickPicks" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px;">
            ${quickPicks.map(q => `
              <button
                type="button"
                data-quick="${esc(q.territoryId)}"
                style="padding:4px 9px;border-radius:999px;border:1px solid #344054;background:#101827;color:#d0d5dd;font-size:11px;font-weight:700;cursor:pointer;"
              >${esc(q.label)}</button>
            `).join('')}
          </div>
        `
        : '';

      container.innerHTML = `
        <div class="map-card">
          <div class="map-disclaimer">REPRESENTAÇÃO TERRITORIAL ILUSTRATIVA — DISTRIBUIÇÃO SIMULADA. NÃO REPRESENTA A LOCALIZAÇÃO REAL DOS VOTOS.</div>
          <div class="map-header">
            <strong>${esc(cfg.label)}</strong>
            <small>${features.length} área(s) · clique para detalhar</small>
          </div>
          <div style="position:relative;margin:10px 0 8px;">
            <input
              id="mapTerritorySearch"
              type="search"
              placeholder="Buscar cidade ou estado pelo nome..."
              autocomplete="off"
              style="width:100%;box-sizing:border-box;padding:9px 12px;border-radius:8px;border:1px solid #344054;background:#0b1220;color:#e4e7ec;font-size:13px;outline:none;"
            />
            <div
              id="mapSearchResults"
              style="display:none;position:absolute;top:100%;left:0;right:0;z-index:20;margin-top:4px;max-height:190px;overflow-y:auto;background:#101827;border:1px solid #344054;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.45);"
            ></div>
          </div>
          ${quickPicksHtml}
          <div class="map-svg-wrap">
            <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(cfg.label)}">
              ${pathsSvg}
            </svg>
          </div>
          <div id="mapTerritoryDetail" style="margin-top:12px;padding:12px;border-radius:10px;background:#0b1220;border:1px solid #344054;font-size:13px;color:#e4e7ec;">
            <span style="opacity:.75;">Clique em um estado ou município no mapa (ou use os atalhos acima) para ver os percentuais simulados.</span>
          </div>
          <div class="map-legend" id="mapLegendDynamic"></div>
        </div>
      `;

      const detailBox = container.querySelector('#mapTerritoryDetail');
      const searchInput = container.querySelector('#mapTerritorySearch');
      const searchResults = container.querySelector('#mapSearchResults');
      const allPaths = container.querySelectorAll('path[data-territory]');
      const pathEls = new Map();
      allPaths.forEach(p => pathEls.set(p.dataset.territory, p));

      const tally = new Map();
      weights.forEach(w => tally.set(w.id, 0));

      activeState = {
        assignments,
        weights,
        revealOrder,
        revealedCount: 0,
        pathEls,
        tally,
        legendEl: container.querySelector('#mapLegendDynamic')
      };

      const showDetail = territoryId => {
        const meta = metaById.get(territoryId);
        if (!meta || !detailBox || !meta.leader) return;

        allPaths.forEach(p => {
          const isSelected = p.dataset.territory === territoryId;
          p.style.opacity = isSelected ? '1' : '0.62';
          p.setAttribute('stroke', isSelected ? '#ffffff' : '#101827');
          p.setAttribute('stroke-width', isSelected ? '1.6' : strokeW);
          if (isSelected && p.parentNode) {
            p.parentNode.appendChild(p);
          }
        });

        const breakdown = simulateLocalBreakdown(
          electionId,
          office.id,
          meta.territoryId,
          meta.leader,
          weights
        );

        detailBox.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
            <strong style="font-size:14px;">${esc(meta.name)}</strong>
            <span style="font-size:10px;padding:3px 7px;border-radius:5px;background:#3a2809;color:#fde68a;font-weight:800;">SIMULADO</span>
          </div>
          ${breakdown.map((row, idx) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;${idx === 0 ? 'font-weight:800;' : 'opacity:.88;'}">
              <span style="display:flex;align-items:center;gap:7px;">
                <span style="width:10px;height:10px;border-radius:2px;background:${row.color};display:inline-block;"></span>
                ${esc(row.number)} · ${esc(row.name)}
              </span>
              <span>${row.pctText}</span>
            </div>
          `).join('')}
        `;
      };

      const renderSuggestions = query => {
        const q = normalizeText(query);
        if (!q) {
          searchResults.style.display = 'none';
          searchResults.innerHTML = '';
          return;
        }

        const matches = searchableList
          .filter(item => item.normName.includes(q))
          .slice(0, 8);

        if (!matches.length) {
          searchResults.innerHTML = `<div style="padding:9px 12px;font-size:12px;color:#98a2b3;">Nenhuma cidade ou estado encontrado.</div>`;
          searchResults.style.display = 'block';
          return;
        }

        searchResults.innerHTML = matches.map(item => `
          <button
            type="button"
            data-pick="${esc(item.territoryId)}"
            style="display:flex;align-items:center;justify-content:space-between;width:100%;padding:8px 12px;border:0;border-bottom:1px solid #1e293b;background:transparent;color:#e4e7ec;font-size:13px;text-align:left;cursor:pointer;"
          >
            <span>${esc(item.name)}</span>
            <span style="width:9px;height:9px;border-radius:2px;background:${item.leader?.color || '#344054'};display:inline-block;"></span>
          </button>
        `).join('');
        searchResults.style.display = 'block';

        searchResults.querySelectorAll('button[data-pick]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.pick;
            const picked = metaById.get(id);
            if (picked) searchInput.value = picked.name;
            searchResults.style.display = 'none';
            showDetail(id);
          });
        });
      };

      container.querySelectorAll('button[data-quick]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.quick;
          const picked = metaById.get(id);
          if (picked && searchInput) searchInput.value = picked.name;
          if (searchResults) searchResults.style.display = 'none';
          showDetail(id);
        });
      });

      if (searchInput && searchResults) {
        searchInput.addEventListener('input', () => {
          renderSuggestions(searchInput.value);
          if (!searchInput.value.trim()) {
            allPaths.forEach(p => {
              p.style.opacity = '1';
              p.setAttribute('stroke', '#101827');
              p.setAttribute('stroke-width', strokeW);
            });
          }
        });

        searchInput.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const firstBtn = searchResults.querySelector('button[data-pick]');
            if (firstBtn) firstBtn.click();
          } else if (e.key === 'Escape') {
            searchResults.style.display = 'none';
          }
        });

        searchInput.addEventListener('focus', () => {
          if (searchInput.value.trim()) renderSuggestions(searchInput.value);
        });
      }

      allPaths.forEach(path => {
        path.addEventListener('click', () => {
          const id = path.dataset.territory;
          const meta = metaById.get(id);
          if (meta && searchInput) searchInput.value = meta.name;
          if (searchResults) searchResults.style.display = 'none';
          showDetail(id);
        });
      });

      updateProgress(0);
    } catch (err) {
      container.innerHTML = `
        <div class="map-card">
          <div class="map-disclaimer">REPRESENTAÇÃO TERRITORIAL ILUSTRATIVA — DISTRIBUIÇÃO SIMULADA. NÃO REPRESENTA A LOCALIZAÇÃO REAL DOS VOTOS.</div>
          <p class="map-fallback">Mapa IBGE indisponível no momento: ${esc(err?.message || 'erro de rede')}.</p>
        </div>
      `;
    }
  }

  window.SESG_BROADCAST_MAP = {
    UF_LIST,
    render: renderBroadcastMap,
    updateProgress
  };
})();
