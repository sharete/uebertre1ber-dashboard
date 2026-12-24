const KNOWN_MAPS = {
    'de_mirage': 'Mirage',
    'de_inferno': 'Inferno',
    'de_dust2': 'Dust 2',
    'de_nuke': 'Nuke',
    'de_overpass': 'Overpass',
    'de_vertigo': 'Vertigo',
    'de_ancient': 'Ancient',
    'de_anubis': 'Anubis',
    'de_train': 'Train',
    'de_cache': 'Cache',
    'cs_office': 'Office',
    'cs_italy': 'Italy'
};

function normalizeMapName(rawName) {
    if (typeof rawName !== 'string') return 'Unknown';
    const name = rawName.trim();
    if (!name || /^\d+$/.test(name) || Object.hasOwn(Object.prototype, name)) return 'Unknown';
    const key = name.toLowerCase().replace(/^workshop\/\d+\//, '').replace(/\s/g, '');
    if (Object.hasOwn(KNOWN_MAPS, key)) return KNOWN_MAPS[key];
    if (KNOWN_MAPS['de_' + key]) return KNOWN_MAPS['de_' + key];
    if (KNOWN_MAPS['cs_' + key]) return KNOWN_MAPS['cs_' + key];
    const label = name.replace(/^(?:de|cs)_/i, '');
    return label ? label[0].toUpperCase() + label.slice(1) : 'Unknown';
}

if (typeof module !== "undefined") module.exports = { normalizeMapName };
