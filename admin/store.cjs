const { get, put, BlobPreconditionFailedError } = require('@vercel/blob');

async function read(key) {
  const result = await get(key, { access: 'private', useCache: false });
  if (!result) return null;
  if (!result.stream || !result.blob.etag) throw new Error('Incomplete read');
  return { value: await new Response(result.stream).json(), etag: result.blob.etag };
}

async function write(key, value, etag) {
  try {
    await put(key, JSON.stringify(value), {
      access: 'private', contentType: 'application/json', addRandomSuffix: false,
      allowOverwrite: etag !== null, ...(etag !== null ? { ifMatch: etag } : {})
    });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError || (etag === null && /already exists/i.test(error.message))) {
      throw Object.assign(new Error('Изменения уже сохранены в другой вкладке. Обновите страницу.'), { status: 409 });
    }
    throw error;
  }
}

module.exports = { read, write };
