'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/** 读取 JSON 文件；文件不存在时返回 fallback */
async function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(await fs.promises.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

/** 先写临时文件再重命名，避免进程中断时留下半个文件 */
async function writeJsonFile(file, data, { pretty = false } = {}) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(temporary, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`, { mode: 0o600 });
  await fs.promises.rename(temporary, file);
}

module.exports = { readJsonFile, writeJsonFile };
