'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const multer = require('multer');
const { handle } = require('../lib/http');
const { detectImageType, uploadDateFolder } = require('../lib/uploads');

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1, fields: 0 },
}).single('image');

/** 聊天图片上传：文件按日期存放在 UPLOAD_DIR，由 /uploads 静态路由提供访问 */
function registerChatRoutes(app, { config }) {
  app.post(
    '/api/chat/images',
    uploadImage,
    handle(async (request, response) => {
      if (!request.file) {
        response.status(400).json({ error: 'image is required' });
        return;
      }
      const imageType = detectImageType(request.file.buffer);
      if (!imageType) {
        response.status(400).json({ error: 'image must be JPEG, PNG, or WebP' });
        return;
      }
      const dateFolder = uploadDateFolder();
      const targetDirectory = path.join(config.UPLOAD_DIR, dateFolder);
      await fs.promises.mkdir(targetDirectory, { recursive: true });
      const filename = `${randomUUID()}.${imageType.extension}`;
      await fs.promises.writeFile(path.join(targetDirectory, filename), request.file.buffer, {
        flag: 'wx',
        mode: 0o600,
      });
      response
        .status(201)
        .set('Cache-Control', 'no-store')
        .json({
          url: `/uploads/${dateFolder}/${filename}`,
          mimeType: imageType.mimeType,
          size: request.file.size,
        });
    }),
  );
}

/** multer 的错误转换成接口错误；其他错误返回 null */
function describeUploadError(error) {
  if (!(error instanceof multer.MulterError)) return null;
  if (error.code === 'LIMIT_FILE_SIZE') return { status: 413, message: 'image must be 5 MB or smaller' };
  return { status: 400, message: 'invalid image upload' };
}

module.exports = { registerChatRoutes, describeUploadError };
