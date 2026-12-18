import {
  INITIAL_BOOKS,
  INITIAL_SHOP_PROFILE,
} from './simpulAksaraStore.js';

export const INITIAL_SHOPS = [
  {
    id: 'simpul-aksara',
    name: 'Simpul Aksara',
    location: 'Tembalang, Kota Semarang, Jawa Tengah, Indonesia',
  },
  {
    id: 'ruang-baca',
    name: 'Ruang Baca',
    location: 'Banyumanik, Kota Semarang, Jawa Tengah',
  },
  {
    id: 'lembar-lama',
    name: 'Lembar Lama',
    location: 'Tlogosari, Kota Semarang, Jawa Tengah',
  },
  {
    id: 'pustaka-kecil',
    name: 'Pustaka Kecil',
    location: 'Pudak Payung, Kota Semarang, Jawa Tengah',
  },
];

const bookEntriesByShop = {
  'ruang-baca': [
    ['Merancang Usaha dari Meja Kecil', 'Nadia Prameswari', 'Bisnis', 2016, 'Ruang Nalar Press', 68000, 'Panduan simulasi menyusun gagasan usaha kecil, mengenali pelanggan, dan menguji langkah awal dengan sumber daya terbatas.'],
    ['Catatan Arus Kas untuk Pemula', 'Dimas Adikara', 'Bisnis', 2018, 'Pustaka Tumbuh', 59000, 'Pengenalan simulasi tentang pencatatan pemasukan, pengeluaran, dan perencanaan kas sederhana.'],
    ['Merek yang Berbicara Pelan', 'Sekar Wulandari', 'Bisnis', 2014, 'Langkah Kecil Media', 72000, 'Ulasan simulasi mengenai identitas merek yang konsisten, mudah dikenali, dan dekat dengan pembacanya.'],
    ['Pasar, Harga, dan Pilihan', 'Fajar Mahendra', 'Bisnis', 2019, 'Kertas Kota', 76000, 'Pengantar simulasi untuk membaca kebutuhan pasar dan mempertimbangkan harga secara bertanggung jawab.'],
    ['Usaha Bersama di Lingkungan Kita', 'Rani Kusumadewi', 'Bisnis', 2012, 'Pustaka Tumbuh', 54000, 'Kumpulan gagasan simulasi tentang kolaborasi warga, pembagian peran, dan keberlanjutan usaha lokal.'],
    ['Dari Ide Menjadi Layanan', 'Banyu Satriya', 'Bisnis', 2020, 'Ruang Nalar Press', 83000, 'Kerangka simulasi untuk mengubah ide menjadi layanan yang bermanfaat dan dapat dievaluasi.'],
    ['Membaca Langit dengan Data', 'Nara Widyaningrum', 'Sains & Logika', 2017, 'Cakrawala Ilmu', 69000, 'Pengantar simulasi tentang pengamatan langit, pencatatan data, dan penalaran berbasis bukti.'],
    ['Pola, Bilangan, dan Rasa Ingin Tahu', 'Raka Maheswara', 'Sains & Logika', 2015, 'Penerbit Sumbu', 62000, 'Contoh-contoh simulasi untuk menemukan pola matematika dalam persoalan sehari-hari.'],
    ['Eksperimen Kecil di Rumah', 'Lintang Prameswari', 'Sains & Logika', 2011, 'Cakrawala Ilmu', 51000, 'Kegiatan simulasi yang mengajak pembaca mengamati perubahan sederhana dengan alat yang mudah ditemukan.'],
    ['Sebuah Pertanyaan tentang Energi', 'Bima Adinata', 'Sains & Logika', 2021, 'Penerbit Sumbu', 78000, 'Bahasan simulasi tentang bentuk energi, perpindahannya, serta cara menyusun pertanyaan yang dapat diuji.'],
    ['Logika di Balik Kabar', 'Svara Kinasih', 'Sains & Logika', 2013, 'Kertas Kota', 57000, 'Latihan simulasi untuk memeriksa alasan, bukti, dan kesimpulan dalam sebuah informasi.'],
    ['Kebun, Tanah, dan Kehidupan', 'Aruna Baskara', 'Sains & Logika', 2018, 'Cakrawala Ilmu', 74000, 'Pengamatan simulasi tentang tanah, tumbuhan, dan hubungan sederhana di lingkungan kebun.'],
    ['Peta Belajar Sepanjang Hayat', 'Kirana Adiwangsa', 'Pendidikan', 2016, 'Rumah Belajar Press', 65000, 'Gagasan simulasi untuk menyusun tujuan belajar dan meninjau perkembangan secara berkala.'],
    ['Kelas yang Memberi Ruang Bertanya', 'Damar Wicaksana', 'Pendidikan', 2019, 'Pustaka Tumbuh', 79000, 'Refleksi simulasi tentang suasana kelas yang mendukung pertanyaan dan diskusi yang sehat.'],
    ['Membaca Bersama, Tumbuh Bersama', 'Aditya Naradipa', 'Pendidikan', 2012, 'Rumah Belajar Press', 52000, 'Catatan simulasi mengenai kebiasaan membaca dan kegiatan belajar bersama di komunitas.'],
    ['Jembatan antara Rumah dan Sekolah', 'Sekar Anindita', 'Pendidikan', 2017, 'Langkah Kecil Media', 71000, 'Ulasan simulasi tentang komunikasi dan dukungan belajar antara keluarga dan sekolah.'],
    ['Hak Warga di Ruang Digital', 'Mahesa Wiratama', 'Hukum', 2020, 'Nalar Hukum Press', 84000, 'Pengenalan simulasi tentang hak, kewajiban, dan kehati-hatian saat menggunakan layanan digital.'],
    ['Mengenal Perjanjian Sehari-hari', 'Ratri Kusumadewi', 'Hukum', 2015, 'Cakrawala Legal', 67000, 'Contoh simulasi untuk memahami unsur dasar perjanjian dalam situasi sehari-hari.'],
    ['Aturan, Komunitas, dan Keadilan', 'Bagas Pranawa', 'Hukum', 2011, 'Nalar Hukum Press', 58000, 'Pembahasan simulasi tentang peran aturan dalam kehidupan bersama dan pencarian keadilan.'],
    ['Bahasa Hukum yang Lebih Jernih', 'Anindya Larasati', 'Hukum', 2018, 'Cakrawala Legal', 76000, 'Latihan simulasi membaca istilah hukum dengan teliti tanpa menganggapnya sebagai nasihat hukum.'],
    ['Melihat Diri dari Jarak yang Cukup', 'Galang Pradipta', 'Pemahaman Diri & Perspektif Tokoh', 2014, 'Ruang Nalar Press', 63000, 'Refleksi fiktif untuk mengenali kebiasaan diri dan mencoba sudut pandang yang berbeda.'],
    ['Surat untuk Pikiran yang Ramai', 'Niskala Paramitha', 'Pemahaman Diri & Perspektif Tokoh', 2017, 'Kertas Kota', 70000, 'Kumpulan esai simulasi tentang jeda, perhatian, dan cara merawat percakapan batin.'],
    ['Menimbang Pilihan dengan Tenang', 'Adikara Putra', 'Pemahaman Diri & Perspektif Tokoh', 2021, 'Langkah Kecil Media', 81000, 'Gagasan simulasi untuk memahami nilai pribadi dan mempertimbangkan pilihan dengan lebih jernih.'],
    ['Tokoh-Tokoh dalam Cermin Waktu', 'Laras Mahardika', 'Pemahaman Diri & Perspektif Tokoh', 2010, 'Rumah Belajar Press', 56000, 'Potret tokoh rekaan dan refleksi simulasi tentang nilai yang membentuk perjalanan hidup.'],
  ],
  'lembar-lama': [
    ['Jejak Dagang di Muara Utara', 'Maya Puspaningrum', 'Sejarah', 2009, 'Arsip Nusantara', 64000, 'Kisah fiktif bergaya arsip tentang perdagangan dan perubahan kehidupan di sebuah muara.'],
    ['Kampung yang Berpindah Nama', 'Rizal Wicaksana', 'Sejarah', 2011, 'Pustaka Masa', 57000, 'Catatan simulasi menelusuri perubahan nama kampung melalui cerita keluarga dan peta lama.'],
    ['Surat-Surat dari Kota Benteng', 'Dewi Anggraini', 'Sejarah', 2006, 'Jejak Timur', 72000, 'Kumpulan surat rekaan yang menggambarkan kehidupan sebuah kota benteng pada masa lampau.'],
    ['Jalur Rempah dan Ingatan Laut', 'Hendra Prabowo', 'Sejarah', 2015, 'Arsip Nusantara', 79000, 'Narasi fiktif tentang pelayaran, pertukaran barang, dan ingatan masyarakat pesisir.'],
    ['Pagi di Stasiun Lama', 'Intan Maharani', 'Sejarah', 2004, 'Pustaka Masa', 49000, 'Fragmen sejarah rekaan tentang stasiun kecil dan orang-orang yang melintasinya.'],
    ['Kronik Kebun di Lereng Timur', 'Surya Pamungkas', 'Sejarah', 2013, 'Jejak Timur', 68000, 'Kronik simulasi mengenai kebun, keluarga, dan perubahan lingkungan di lereng timur.'],
    ['Batas Kota dalam Peta Kertas', 'Ayu Lestari', 'Sejarah', 2018, 'Arsip Nusantara', 83000, 'Penelusuran fiktif tentang batas kota dan cara sebuah peta merekam perubahan ruang.'],
    ['Malam ketika Menara Jam Berhenti', 'Tegar Prakoso', 'Sejarah', 2008, 'Pustaka Masa', 61000, 'Cerita rekaan berlatar sebuah menara jam dan ingatan warga terhadap satu malam panjang.'],
    ['Rumah Singgah di Jalan Pos', 'Niken Arum', 'Sejarah', 2016, 'Jejak Timur', 75000, 'Kisah simulasi mengenai rumah singgah dan perjalanan yang menghubungkan banyak kota.'],
    ['Arsip Kecil dari Pasar Lama', 'Wahyu Kurniawan', 'Sejarah', 2012, 'Arsip Nusantara', 66000, 'Fragmen dokumen rekaan tentang pasar lama, pedagang, dan kebiasaan yang berubah.'],
    ['Mengenal Hak dalam Pergaulan Warga', 'Prita Handayani', 'Hukum', 2017, 'Cakrawala Legal', 71000, 'Pengantar simulasi tentang hak dan tanggung jawab warga dalam kehidupan bermasyarakat.'],
    ['Bahasa Perjanjian yang Sederhana', 'Danu Prasetyo', 'Hukum', 2014, 'Nalar Hukum Press', 62000, 'Latihan fiktif memahami susunan perjanjian dengan contoh yang dekat dengan keseharian.'],
    ['Ruang Aman dan Aturan Bersama', 'Mira Safitri', 'Hukum', 2021, 'Cakrawala Legal', 86000, 'Pembahasan simulasi tentang aturan, perlindungan, dan tanggung jawab dalam ruang bersama.'],
    ['Membaca Peraturan dengan Cermat', 'Rangga Pranata', 'Hukum', 2010, 'Penerbit Sumbu', 55000, 'Panduan simulasi untuk mencari bagian penting dan memahami konteks sebuah peraturan.'],
    ['Keadilan dalam Cerita Sehari-hari', 'Sinta Maharani', 'Hukum', 2019, 'Nalar Hukum Press', 78000, 'Esai rekaan yang mengajak pembaca menimbang keadilan pada persoalan sehari-hari.'],
    ['Hak Cipta untuk Karya Kecil', 'Bram Widyanto', 'Hukum', 2016, 'Cakrawala Legal', 69000, 'Pengenalan simulasi tentang karya, atribusi, dan penghormatan terhadap hak pencipta.'],
    ['Bunyi Kota dalam Sketsa', 'Raisa Kinasih', 'Seni & Musik', 2013, 'Nada Kertas', 63000, 'Catatan kreatif fiktif yang mengubah bunyi kota menjadi ritme dan sketsa.'],
    ['Warna pada Piring Tua', 'Yoga Mahardika', 'Seni & Musik', 2007, 'Pustaka Rupa', 52000, 'Eksplorasi simulasi tentang warna, benda lama, dan cerita yang dibayangkan dari permukaannya.'],
    ['Lagu-Lagu dari Ruang Belakang', 'Citra Pertiwi', 'Seni & Musik', 2018, 'Rumah Garis Press', 74000, 'Kumpulan lagu rekaan dan catatan tentang proses kreatif di ruang sederhana.'],
    ['Membuat Irama dari Jeda', 'Fikri Wibisana', 'Seni & Musik', 2011, 'Nada Kertas', 58000, 'Latihan simulasi mendengar jeda, pola, dan kemungkinan irama dalam keseharian.'],
    ['Berjalan Pulang ke Pikiran Sendiri', 'Aluna Paramesti', 'Pemahaman Diri & Perspektif Tokoh', 2015, 'Ruang Nalar', 67000, 'Refleksi fiktif tentang mengenali kebutuhan diri melalui pengalaman tokoh rekaan.'],
    ['Percakapan dengan Diri yang Lain', 'Rafi Adinugraha', 'Pemahaman Diri & Perspektif Tokoh', 2020, 'Kertas Kota', 82000, 'Esai simulasi mengenai perubahan perspektif, pilihan, dan cara memahami pengalaman.'],
  ],
  'pustaka-kecil': [
    ['Kelas Penuh Rasa Ingin Tahu', 'Alya Nirmala', 'Pendidikan', 2018, 'Rumah Belajar Press', 72000, 'Gagasan simulasi tentang kegiatan belajar yang menumbuhkan rasa ingin tahu dan keberanian mencoba.'],
    ['Membaca Nyaring Setiap Hari', 'Rendra Saputra', 'Pendidikan', 2014, 'Pustaka Tumbuh', 54000, 'Panduan rekaan untuk membangun kebiasaan membaca nyaring di rumah dan ruang belajar.'],
    ['Bermain Angka, Memahami Pola', 'Nisa Ramadhani', 'Pendidikan', 2019, 'Langkah Kecil Media', 76000, 'Aktivitas matematika simulasi yang memperkenalkan pola lewat permainan sederhana.'],
    ['Belajar dari Kebun Sekolah', 'Farhan Maulana', 'Pendidikan', 2011, 'Rumah Belajar Press', 49000, 'Catatan simulasi tentang kegiatan belajar lintas pelajaran melalui pengamatan kebun.'],
    ['Pertanyaan Baik untuk Sains Kecil', 'Tari Puspita', 'Pendidikan', 2021, 'Cakrawala Ilmu', 83000, 'Contoh rekaan menyusun pertanyaan sains yang terukur untuk kegiatan belajar anak.'],
    ['Buku Harian Seorang Pembelajar', 'Rafi Pradana', 'Pendidikan', 2016, 'Pustaka Tumbuh', 65000, 'Jurnal fiktif yang menunjukkan cara meninjau proses belajar dan mencatat hal baru.'],
    ['Mendengar Banyak Suara di Kelas', 'Mila Kusuma', 'Pendidikan', 2013, 'Langkah Kecil Media', 59000, 'Refleksi simulasi mengenai kerja kelompok, perbedaan pendapat, dan suasana kelas.'],
    ['Jembatan Kata dan Gambar', 'Dio Kurnia', 'Pendidikan', 2017, 'Rumah Belajar Press', 70000, 'Kegiatan rekaan menghubungkan kata dan gambar untuk mendukung pemahaman bacaan.'],
    ['Mengapa Bayangan Berubah?', 'Nadira Putri', 'Sains & Logika', 2015, 'Cakrawala Ilmu', 61000, 'Eksperimen simulasi untuk mengamati hubungan arah cahaya dan perubahan bayangan.'],
    ['Kecil-Kecil Mengamati Cuaca', 'Rizky Ananta', 'Sains & Logika', 2020, 'Penerbit Sumbu', 78000, 'Panduan simulasi mencatat cuaca harian dan mencari pola tanpa menarik kesimpulan berlebihan.'],
    ['Warung dengan Buku Catatan', 'Salma Azzahra', 'Bisnis', 2012, 'Pustaka Tumbuh', 52000, 'Cerita simulasi tentang usaha kecil, pencatatan sederhana, dan pelayanan kepada pelanggan.'],
    ['Harga yang Adil untuk Semua', 'Bagus Firmansyah', 'Bisnis', 2018, 'Ruang Nalar Press', 75000, 'Pengantar simulasi menimbang biaya, manfaat, dan harga dalam sebuah usaha.'],
    ['Kemasan, Cerita, dan Kepercayaan', 'Celine Maheswari', 'Bisnis', 2016, 'Kertas Kota', 69000, 'Ulasan fiktif tentang kemasan dan komunikasi yang jujur dalam membangun kepercayaan pelanggan.'],
    ['Berbagi Peran dalam Usaha Keluarga', 'Ilham Setiawan', 'Bisnis', 2021, 'Langkah Kecil Media', 82000, 'Skenario simulasi tentang pembagian peran, kesepakatan, dan tujuan dalam usaha keluarga.'],
    ['Langkah Tenang di Hari yang Ramai', 'Putri Amalia', 'Pemahaman Diri & Perspektif Tokoh', 2014, 'Ruang Nalar', 64000, 'Refleksi rekaan untuk mengenali kebutuhan istirahat dan menjaga perhatian di tengah kesibukan.'],
    ['Belajar dari Pilihan Tokoh', 'Rama Wicaksono', 'Pemahaman Diri & Perspektif Tokoh', 2017, 'Pustaka Tumbuh', 71000, 'Kisah tokoh fiktif dan pertanyaan simulasi tentang nilai di balik sebuah keputusan.'],
    ['Menerima Perubahan dengan Lentur', 'Dinda Maharani', 'Pemahaman Diri & Perspektif Tokoh', 2010, 'Kertas Kota', 55000, 'Esai simulasi tentang perubahan, harapan, dan cara tokoh rekaan menyusun ulang rencana.'],
    ['Banyak Jalan untuk Menjadi Berani', 'Bima Prasetya', 'Pemahaman Diri & Perspektif Tokoh', 2019, 'Langkah Kecil Media', 79000, 'Cerita fiktif mengenai keberanian yang tumbuh dari langkah kecil dan dukungan sekitar.'],
  ],
};

const shopById = new Map(INITIAL_SHOPS.map((shop) => [shop.id, shop]));
const shopBooks = Object.fromEntries(INITIAL_SHOPS.map((shop) => [
  shop.id,
  shop.id === 'simpul-aksara'
    ? INITIAL_BOOKS
    : bookEntriesByShop[shop.id].map(
      ([title, author, category, year, publisher, price, description], index) => {
        const sequence = index + 1;
        const digitalId = `BL-${shop.id === 'ruang-baca' ? 'RB' : shop.id === 'lembar-lama' ? 'LL' : 'PK'}-${String(sequence).padStart(4, '0')}`;
        return {
          id: `${shop.id}-${String(sequence).padStart(3, '0')}`,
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
          business: shopById.get(shop.id).name,
          businessLocation: shopById.get(shop.id).location,
          coverData: '',
          ownershipHistory: [],
          blockchainStatus: 'Belum terintegrasi',
          transactionSignature: '',
          isSimulation: true,
          coverVariant: sequence,
          createdAt: null,
          updatedAt: null,
        };
      },
    ),
]));

let nextCoverVariant = INITIAL_BOOKS.length + 1;
for (const shop of INITIAL_SHOPS.slice(1)) {
  for (const book of shopBooks[shop.id]) {
    book.coverVariant = nextCoverVariant;
    nextCoverVariant += 1;
  }
}

for (const book of shopBooks['simpul-aksara']) {
  book.shopId = 'simpul-aksara';
}

export const INITIAL_CATALOG_BOOKS = INITIAL_SHOPS.flatMap((shop) => (
  shopBooks[shop.id].map((book) => ({
    ...book,
    shopId: shop.id,
    business: shop.name,
    businessLocation: shop.location,
  }))
));

export const INITIAL_SHOP_PROFILES = {
  'simpul-aksara': { ...INITIAL_SHOP_PROFILE },
  'ruang-baca': {
    name: 'Ruang Baca',
    location: shopById.get('ruang-baca').location,
    status: 'Aktif',
    description: 'Koleksi bacaan simulasi untuk belajar, bernalar, dan mengembangkan gagasan.',
    logoData: '',
    ownerName: '',
    ownerPhotoData: '',
    email: '',
    contact: '',
    joinedAt: '',
  },
  'lembar-lama': {
    name: 'Lembar Lama',
    location: shopById.get('lembar-lama').location,
    status: 'Aktif',
    description: 'Koleksi buku simulasi tentang sejarah, hukum, seni, dan perspektif diri.',
    logoData: '',
    ownerName: '',
    ownerPhotoData: '',
    email: '',
    contact: '',
    joinedAt: '',
  },
  'pustaka-kecil': {
    name: 'Pustaka Kecil',
    location: shopById.get('pustaka-kecil').location,
    status: 'Aktif',
    description: 'Koleksi bacaan simulasi untuk pendidikan, sains, bisnis, dan pengembangan diri.',
    logoData: '',
    ownerName: '',
    ownerPhotoData: '',
    email: '',
    contact: '',
    joinedAt: '',
  },
};

export function getInitialCatalogCounts() {
  return INITIAL_SHOPS.map((shop) => ({
    ...shop,
    count: INITIAL_CATALOG_BOOKS.filter((book) => book.shopId === shop.id).length,
  }));
}
