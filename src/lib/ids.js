export function uniqueId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}:${crypto.randomUUID()}`
  return `${prefix}:${Date.now()}:${Math.random().toString(16).slice(2)}`
}

/** 换一个新的持久 id */
export function renewPersistentId(storage, key, prefix) {
  try {
    storage.removeItem(key)
  } catch {
    // 存储不可用时本来就没有保存
  }
  return persistentId(storage, key, prefix)
}

/** 从 storage 读取持久 id，不存在则生成并保存；存储不可用时退化为一次性 id */
export function persistentId(storage, key, prefix) {
  try {
    const existing = storage.getItem(key)
    if (existing) return existing
    const value = uniqueId(prefix)
    storage.setItem(key, value)
    return value
  } catch {
    return uniqueId(prefix)
  }
}
