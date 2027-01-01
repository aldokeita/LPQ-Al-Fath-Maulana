// Pilihan tahun rekap, terbaru dulu: dari tahun absensi paling awal sampai tahun ini.
// Tanpa earliestDate (belum termuat atau gagal), tahun lalu tetap ditawarkan.
export const buildAttendanceYears = ({ earliestDate, currentYear }) => {
  const parsed = Number.parseInt(String(earliestDate || '').slice(0, 4), 10);
  const firstYear = parsed > 0 && parsed <= currentYear ? parsed : currentYear - 1;
  return Array.from({ length: currentYear - firstYear + 1 }, (_, index) => currentYear - index);
};
