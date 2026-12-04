'use strict';

function validateVoiceIdentity(value) {
  const identity = String(value || '').trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(identity)) throw new Error('identity is invalid');
  return identity;
}

function validateVoiceName(value) {
  const name = String(value || '').trim();
  // eslint-disable-next-line no-control-regex -- 拒绝控制字符
  if (!name || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('name is invalid');
  return name;
}

module.exports = { validateVoiceIdentity, validateVoiceName };
