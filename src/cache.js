const fs = require('fs');
const path = require('path');

const CACHE_FILE = path.join(__dirname, '../data/match_cache.json');
// Match statistics are immutable. Keeping them for two years avoids re-fetching
// the same 100-match analysis window on every scheduled dashboard update.
const MAX_AGE_DAYS = 730;

class Cache {
  constructor() {
    this.data = Object.create(null);
    this.loaded = false;
    this.dirty = false;
  }

  load() {
    if (this.loaded) return;
    if (fs.existsSync(CACHE_FILE)) {
      const entries = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid match cache');
      Object.assign(this.data, entries);
      this.evict();
    }
    this.loaded = true;
  }

  get(key) {
    this.load();
    return this.data[key];
  }

  set(key, value) {
    this.load();
    // Attach a timestamp for eviction
    this.data[key] = { ...value, __cachedAt: Date.now() };
    this.dirty = true;
  }

  evict() {
    const cutoff = Date.now() - (MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
    let removed = 0;
    for (const key of Object.keys(this.data)) {
      const entry = this.data[key];
      if (entry && entry.__cachedAt && entry.__cachedAt < cutoff) {
        delete this.data[key];
        removed++;
      }
    }
    if (removed > 0) {
      this.dirty = true;
      console.log(`🧹 Cache: evicted ${removed} entries older than ${MAX_AGE_DAYS} days`);
    }
  }

  save() {
    if (!this.loaded || !this.dirty) return;
    const temporary = CACHE_FILE + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(this.data));
    fs.renameSync(temporary, CACHE_FILE);
    this.dirty = false;
  }
}

module.exports = new Cache();
