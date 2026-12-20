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

  const geoCache = new Map();

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getIbgeUrl(settings) {
    const scope = settings?.map_scope || 'brazil_states';
    const stateCode = String(settings?.state_code || '').trim();
    const muniCode = String(settings?.municipality_code || '').trim();

    if (scope === 'brazil_states' || scope === 'president') {
      return {
        url: 'https://servicodados.ibge.gov.br/api/v3/malhas/paises/BR?resolucao=2&formato=application/vnd.geo+json',
        label: 'Brasil — Estados (UF · IBGE)',
        supported: true
      };
    }

    if (scope === 'state_municipalities' || scope === 'governor') {
      if (!stateCode) {
        return { supported: false, reason: 'Selecione o estado (UF) nas configurações da transmissão para carregar os municípios do IBGE.' };
      }
      return {
        url: `https://servicodados.ibge.gov.br/api/v3/malhas/estados/${encodeURIComponent(stateCode)}?resolucao=5&formato=application/vnd.geo+json`,
        label: `Estado ${stateCode} — Municípios (IBGE)`,
        supported: true
      };
    }

    if (scope === 'municipality' || scope === 'municipal') {
      if (!muniCode) {
        return { supported: false, reason: 'Informe o código IBGE do município para exibir a malha municipal.' };
      }
      return {
        url: `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${encodeURIComponent(muniCode)}?formato=application/vnd.geo+json`,
        label: `Município ${muniCode} (IBGE)`,
        supported: true
      };
    }

    return {
      supported: false,
      reason: 'Não há divisão territorial oficial do IBGE configurada para este tipo de eleição.'
    };
  }

  async function fetchGeoJson(url) {
    if (geoCache.has(url)) return geoCache.get(url);

    const storageKey = 'sesg_ibge_' + hash32(url);
    try {
      const cached = sessionStorage.getItem(storageKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        geoCache.set(url, parsed);
        return parsed;
      }
    } catch {}

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Falha ao consultar malha do IBGE (HTTP ${resp.status}).`);
    }

    const geojson = await resp.json();
    geoCache.set(url, geojson);

    try {
      sessionStorage.setItem(storageKey, JSON.stringify(geojson));
    } catch {}

    return geojson;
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

  function buildAssignments(features, candidates, settings, office) {
    const saved = settings?.territory_assignments && typeof settings.territory_assignments === 'object'
      ? settings.territory_assignments
      : null;

    const officeSaved = saved?.[office.id] || saved?.[office.name] || null;
    const totalVotes = Math.max(1, Number(office.total || 0) - Number(office.blank || 0) - Number(office.null || 0));
    const sumCandVotes = candidates.reduce((acc, c) => acc + Number(c.votes || 0), 0);
    const denom = sumCandVotes > 0 ? sumCandVotes : totalVotes;

    const weights = candidates.map((c, idx) => ({
      id: String(c.id),
      color: PALETTE[idx % PALETTE.length],
      share: denom > 0 ? Number(c.votes || 0) / denom : 0
    }));

    if (!weights.length) return new Map();

    const scored = features.map((feat, i) => {
      const props = feat.properties || {};
      const territoryId = String(
        props.codarea || props.CD_MUN || props.CD_UF || props.id || feat.id || `area_${i}`
      );
      const name = String(props.nome || props.NM_MUN || props.NM_UF || territoryId);
      const key = `${settings?.election_id || ''}:${office.id}:${territoryId}`;
      const score = hash32(key);
      return { territoryId, name, score, feat };
    });

    const result = new Map();

    if (officeSaved && typeof officeSaved === 'object') {
      for (const item of scored) {
        const assignedId = officeSaved[item.territoryId];
        const match = weights.find(w => w.id === String(assignedId));
        if (match) result.set(item.territoryId, match);
      }
    }

    const unassigned = scored
      .filter(item => !result.has(item.territoryId))
      .sort((a, b) => a.score - b.score);

    if (unassigned.length) {
      let cursor = 0;
      for (const w of weights) {
        const count = Math.round(w.share * unassigned.length);
        for (let k = 0; k < count && cursor < unassigned.length; k++, cursor++) {
          result.set(unassigned[cursor].territoryId, w);
        }
      }
      const leader = weights[0];
      while (cursor < unassigned.length) {
        result.set(unassigned[cursor].territoryId, leader);
        cursor++;
      }
    }

    return result;
  }

  async function renderBroadcastMap(container, settings, office, electionId) {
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
      const geojson = await fetchGeoJson(cfg.url);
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

      const assignments = buildAssignments(features, office.candidates || [], settings, office);

      const pathsSvg = features.map((feat, i) => {
        const props = feat.properties || {};
        const territoryId = String(
          props.codarea || props.CD_MUN || props.CD_UF || props.id || feat.id || `area_${i}`
        );
        const name = String(props.nome || props.NM_MUN || props.NM_UF || territoryId);
        const d = geometryToPath(feat.geometry, project);
        if (!d) return '';
        const w = assignments.get(territoryId);
        const fill = w ? w.color : '#344054';
        return `<path d="${d}" fill="${fill}" stroke="#101827" stroke-width="0.6" data-name="${esc(name)}"><title>${esc(name)}</title></path>`;
      }).join('');

      const legendHtml = (office.candidates || []).map((c, idx) => `
        <div class="map-legend-item">
          <span class="map-swatch" style="background:${PALETTE[idx % PALETTE.length]}"></span>
          <span>${esc(c.number)} · ${esc(c.name)}</span>
        </div>
      `).join('');

      container.innerHTML = `
        <div class="map-card">
          <div class="map-disclaimer">REPRESENTAÇÃO TERRITORIAL ILUSTRATIVA — DISTRIBUIÇÃO SIMULADA. NÃO REPRESENTA A LOCALIZAÇÃO REAL DOS VOTOS.</div>
          <div class="map-header">
            <strong>${esc(cfg.label)}</strong>
            <small>${features.length} área(s)</small>
          </div>
          <div class="map-svg-wrap">
            <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(cfg.label)}">
              ${pathsSvg}
            </svg>
          </div>
          <div class="map-legend">${legendHtml}</div>
        </div>
      `;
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
    render: renderBroadcastMap
  };
})();
