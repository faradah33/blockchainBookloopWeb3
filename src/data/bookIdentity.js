function createHashPayload(book, digitalId) {
  return JSON.stringify({
    digitalId,
    title: book.title || '',
    author: book.author || '',
    publisher: book.publisher || '',
    year: Number(book.year) || 0,
    category: book.category || '',
    description: book.description || '',
    condition: book.condition || '',
    price: Number(book.price) || 0,
  });
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function createDigitalId() {
  const suffix = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID().replaceAll('-', '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `BL-SA-${suffix}`;
}

export async function hashBookCopy(book, copy) {
  const digitalId = copy.digitalId || createDigitalId();
  const identityCopy = { ...copy, digitalId };
  const hashPayload = createHashPayload(book, digitalId);
  if (copy.hash && copy.hashPayload === hashPayload) return copy;
  if (!globalThis.crypto?.subtle) {
    throw new Error('Browser ini tidak mendukung pembuatan hash SHA-256 yang aman.');
  }

  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(hashPayload),
  );
  const previousHistory = Array.isArray(copy.hashHistory) ? copy.hashHistory : [];
  const hashHistory = copy.hash
    ? [...previousHistory, {
      hash: copy.hash,
      version: copy.hashVersion || 1,
      createdAt: copy.hashUpdatedAt || null,
    }]
    : previousHistory;

  return {
    ...identityCopy,
    hash: bytesToHex(digest),
    hashPayload,
    hashVersion: (Number(copy.hashVersion) || 0) + 1,
    hashUpdatedAt: new Date().toISOString(),
    hashHistory,
  };
}

export async function ensureBookHashes(book) {
  let copies = Array.isArray(book.copies)
    ? book.copies
    : book.digitalId
      ? [{
        digitalId: book.digitalId,
        blockchainStatus: book.blockchainStatus || 'Belum terintegrasi',
        transactionSignature: book.transactionSignature || '',
        ownershipHistory: book.ownershipHistory || [],
      }]
      : [];
  const desiredCopyCount = Math.max(0, Math.floor(Number(book.stock) || 0));
  if (copies.length < desiredCopyCount) {
    copies = [
      ...copies,
      ...Array.from({ length: desiredCopyCount - copies.length }, () => ({
        digitalId: createDigitalId(),
        hash: '',
        hashPayload: '',
        hashVersion: 0,
        hashHistory: [],
        blockchainStatus: 'Belum terintegrasi',
        transactionSignature: '',
        ownershipHistory: [],
      })),
    ];
  }
  const hashedCopies = await Promise.all(copies.map((copy) => hashBookCopy(book, copy)));

  return {
    ...book,
    copies: hashedCopies,
    digitalId: hashedCopies[0]?.digitalId || '',
  };
}
