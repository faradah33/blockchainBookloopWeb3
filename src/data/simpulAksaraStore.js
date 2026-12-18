export const INVENTORY_STORAGE_KEY = 'bookloop:simpul-aksara:inventory:v1';
export const PROFILE_STORAGE_KEY = 'bookloop:simpul-aksara:profile:v1';
export const ACTIVITY_STORAGE_KEY = 'bookloop:simpul-aksara:activity:v1';
export const TRANSACTIONS_STORAGE_KEY = 'bookloop:simpul-aksara:transactions:v1';
export const DEMO_HISTORY_HASH_USAGE_STORAGE_KEY = 'bookloop:simpul-aksara:demo-history-hash-usage:v1';
export const INVENTORY_TARGET = 20;
export const BOOK_CATEGORIES = [
  'Seni & Musik',
  'Pendidikan',
  'Bisnis',
  'Psikologi',
  'Hukum',
  'Sejarah',
  'Sains & Logika',
  'Pemahaman Diri & Perspektif Tokoh',
];

const bookEntries = [
  ['Arsip Warna di Ujung Senja', 'Nara Widyaningrum', 'Seni & Musik', 2008, 'Rumah Garis Press', 59000, 'Eksplorasi simulasi tentang warna, suasana senja, dan cara sebuah arsip menyimpan kesan.'],
  ['Mendengar Bentuk, Melihat Bunyi', 'Raka Maheswara', 'Seni & Musik', 2011, 'Nada Kertas', 65000, 'Catatan simulasi yang membayangkan hubungan antara bunyi, bentuk, dan pengalaman berkarya.'],
  ['Ruang Kecil untuk Imajinasi', 'Lintang Prameswari', 'Seni & Musik', 2005, 'Pustaka Rupa', 48000, 'Gagasan simulasi tentang ruang sederhana sebagai tempat tumbuhnya imajinasi visual.'],
  ['Anatomi Sebuah Ilustrasi', 'Bima Adinata', 'Seni & Musik', 2013, 'Garis Utara', 72000, 'Uraian simulasi mengenai unsur-unsur yang dapat membentuk sebuah ilustrasi.'],
  ['Catatan dari Studio yang Sepi', 'Svara Kinasih', 'Seni & Musik', 2007, 'Lentera Visual', 53000, 'Fragmen simulasi tentang suasana studio, proses kreatif, dan jeda dalam berkarya.'],
  ['Ritme dalam Benda Sehari-hari', 'Aruna Baskara', 'Seni & Musik', 2010, 'Nada Kertas', 61000, 'Pengamatan simulasi terhadap ritme dan pola yang hadir pada benda keseharian.'],
  ['Warna, Tekstur, dan Ingatan', 'Kirana Adiwangsa', 'Seni & Musik', 2014, 'Rumah Garis Press', 78000, 'Refleksi simulasi mengenai bagaimana warna dan tekstur dapat mengingatkan pada pengalaman.'],
  ['Sebelum Kanvas Menjadi Cerita', 'Damar Wicaksana', 'Seni & Musik', 2004, 'Pustaka Rupa', 46000, 'Cerita simulasi tentang berbagai kemungkinan sebelum sebuah kanvas menjadi karya.'],
  ['Kota yang Menyimpan Jejak Hujan', 'Aditya Naradipa', 'Sejarah', 2009, 'Jejak Timur', 56000, 'Kisah simulasi yang menelusuri perubahan sebuah kota melalui jejak dan ingatan warganya.'],
  ['Peta Ingatan di Tanah Pesisir', 'Sekar Anindita', 'Sejarah', 2006, 'Arsip Nusantara', 50000, 'Catatan simulasi tentang peta, kehidupan pesisir, dan ingatan lintas generasi.'],
  ['Sebelum Jalan-Jalan Itu Bernama', 'Mahesa Wiratama', 'Sejarah', 2012, 'Jejak Timur', 64000, 'Penelusuran simulasi mengenai ruang kota sebelum jalan-jalannya memiliki nama.'],
  ['Kronik dari Balik Gerbang Lama', 'Ratri Kusumadewi', 'Sejarah', 2003, 'Pustaka Masa', 49000, 'Kronik simulasi tentang sebuah gerbang lama dan lapisan cerita di sekitarnya.'],
  ['Pelabuhan, Pedagang, dan Perubahan Zaman', 'Bagas Pranawa', 'Sejarah', 2014, 'Arsip Nusantara', 69000, 'Gambaran simulasi tentang pelabuhan, perdagangan, dan perubahan kehidupan masyarakat.'],
  ['Rumah-Rumah dalam Ingatan Kota', 'Anindya Larasati', 'Sejarah', 2008, 'Pustaka Masa', 58000, 'Catatan simulasi yang melihat rumah sebagai penanda perubahan dan ingatan kota.'],
  ['Catatan Kecil dari Abad yang Lewat', 'Galang Pradipta', 'Sejarah', 2005, 'Jejak Timur', 45000, 'Kumpulan catatan simulasi yang mengajak pembaca membayangkan kehidupan masa lampau.'],
  ['Di Antara Peta dan Kekuasaan', 'Niskala Paramitha', 'Sejarah', 2011, 'Arsip Nusantara', 67000, 'Ulasan simulasi mengenai peta sebagai gambaran ruang dan pengaruh kekuasaan.'],
  ['Ruang Publik dan Batas Keadilan', 'Adikara Putra', 'Hukum', 2010, 'Nalar Hukum Press', 74000, 'Pengantar simulasi untuk memikirkan ruang publik, aturan, dan gagasan keadilan.'],
  ['Membaca Hukum dari Kehidupan Sehari-hari', 'Laras Mahardika', 'Hukum', 2013, 'Cakrawala Legal', 63000, 'Tinjauan simulasi mengenai bagaimana aturan berjumpa dengan pengalaman sehari-hari.'],
  ['Peta Sunyi dalam Pikiran', 'Amara Wening', 'Psikologi', 2007, 'Ruang Nalar', 55000, 'Refleksi simulasi tentang pikiran, ruang batin, dan cara seseorang mengenali dirinya.'],
  ['Cara Kita Mengingat dan Melupakan', 'Banyu Satriya', 'Psikologi', 2012, 'Ruang Nalar', 60000, 'Pengantar simulasi yang mengajak pembaca merenungkan ingatan dan proses melupakan.'],
];

export const INITIAL_BOOKS = bookEntries.map(
  ([title, author, category, year, publisher, price, description], index) => {
    const digitalId = `BL-SA-${String(index + 1).padStart(4, '0')}`;

    return {
      id: `simpul-aksara-${String(index + 1).padStart(3, '0')}`,
      digitalId,
      copies: [{
        digitalId,
        blockchainStatus: 'Belum terintegrasi',
        transactionSignature: '',
        ownershipHistory: [],
      }],
      title,
      author,
      category,
      year,
      publisher,
      price,
      condition: 'Baik',
      description,
      stock: 1,
      status: 'available',
      archived: false,
      isPublic: true,
      business: 'Simpul Aksara',
      businessLocation: 'Tembalang, Kota Semarang, Jawa Tengah, Indonesia',
      coverData: '',
      ownershipHistory: [],
      blockchainStatus: 'Belum terintegrasi',
      transactionSignature: '',
      isSimulation: true,
      coverVariant: index + 1,
      createdAt: null,
      updatedAt: null,
    };
  },
);

export const INITIAL_SHOP_PROFILE = {
  name: 'Simpul Aksara',
  location: 'Tembalang, Kota Semarang, Jawa Tengah, Indonesia',
  status: 'Aktif',
  description: '',
  logoData: '',
  ownerName: '',
  ownerPhotoData: '',
  email: '',
  contact: '',
  joinedAt: '',
};

export function readLocalData(key, fallback, isValid, label) {
  try {
    const stored = window.localStorage.getItem(key);

    if (stored === null) {
      return { value: fallback, hasStoredValue: false, error: '' };
    }

    const value = JSON.parse(stored);

    if (!isValid(value)) {
      throw new Error(`Format data ${label} tidak valid.`);
    }

    return { value, hasStoredValue: true, error: '' };
  } catch (error) {
    console.error(`Gagal membaca ${label} dari penyimpanan lokal.`, error);
    return {
      value: fallback,
      hasStoredValue: true,
      error: `Data ${label} gagal dibaca dari penyimpanan lokal.`,
    };
  }
}

export function writeLocalData(key, value, label) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return { ok: true, error: '' };
  } catch (error) {
    console.error(`Gagal menyimpan ${label} ke penyimpanan lokal.`, error);
    return {
      ok: false,
      error: `Data ${label} gagal disimpan. Periksa ruang penyimpanan browser.`,
    };
  }
}
