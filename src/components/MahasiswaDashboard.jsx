import { useState, useEffect, useRef } from "react";
import { supabase } from "../supabaseClient";
import {
  extractTextFromImage,
  extractTextFromPDF,
  matchOcrWithRules,
} from "../utils/ocrEngine";
import {
  Camera,
  FileUp,
  Calculator,
  FolderOpen,
  Bell,
  CheckCircle,
  Clock,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

export default function MahasiswaDashboard({ profile, onLogout }) {
  const [activeTab, setActiveTab] = useState("hero"); // 'hero' | 'arsip'
  const [activeTool, setActiveTool] = useState(null); // 'scan' | 'pdf' | 'manual'
  const [aturanList, setAturanList] = useState([]);
  const [pengajuanList, setPengajuanList] = useState([]);
  const [latestAnnouncement, setLatestAnnouncement] = useState(null);
  const [expandAnnouncement, setExpandAnnouncement] = useState(false);
  const [processing, setProcessing] = useState(false);

  // State Kamera Scan
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);

  // State Kalkulator Manual
  const [manualKegiatan, setManualKegiatan] = useState("");
  const [manualKategori, setManualKategori] = useState("");
  const [manualTingkat, setManualTingkat] = useState("");
  const [manualPeran, setManualPeran] = useState("");
  const [manualFile, setManualFile] = useState(null);

  const TARGET_SKKM = 28;

  // Fetch data awal
  const fetchAllData = async () => {
    const { data: rules } = await supabase
      .from("aturan_skkm")
      .select("*")
      .order("id");
    if (rules) {
      const uniqueRules = rules.filter(
        (item, index, self) =>
          index ===
          self.findIndex(
            (t) =>
              t.kategori === item.kategori &&
              t.tingkat === item.tingkat &&
              t.peran === item.peran,
          ),
      );
      setAturanList(uniqueRules);
    }

    const { data: submissions } = await supabase
      .from("pengajuan_skkm")
      .select("*")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false });
    if (submissions) setPengajuanList(submissions);
  };

  // Background Polling Pengumuman Peraturan setiap 15 detik
  const fetchAnnouncementOnly = async () => {
    const { data } = await supabase
      .from("pengumuman_aturan")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1);
    if (data && data.length > 0) {
      setLatestAnnouncement(data[0]);
    }
  };

  useEffect(() => {
    fetchAllData();
    fetchAnnouncementOnly();
    const interval = setInterval(fetchAnnouncementOnly, 15000);
    return () => clearInterval(interval);
  }, []);

  // Fungsi Pengecekan Duplikat File Sertifikat (Mengabaikan pengajuan yang berstatus 'ditolak')
  const isDuplicateFile = (file) => {
    if (!file || !file.name) return false;
    const cleanFileName = file.name
      .replace(/\.[^/.]+$/, "")
      .trim()
      .toLowerCase();

    return pengajuanList
      .filter((item) => item.status !== "ditolak")
      .some((item) => {
        const existingName = (item.nama_kegiatan || "").trim().toLowerCase();
        const existingUrl = decodeURIComponent(
          item.file_url || "",
        ).toLowerCase();
        return (
          existingName === cleanFileName ||
          existingUrl.includes(cleanFileName.replace(/\s+/g, "_")) ||
          existingUrl.includes(file.name.toLowerCase())
        );
      });
  };

  // Fungsi Pengecekan Duplikat Teks Hasil OCR (Mengabaikan pengajuan yang berstatus 'ditolak')
  const isDuplicateOcrText = (rawText) => {
    if (!rawText || rawText.trim().length <= 30) return false;
    const normalizedNew = rawText.trim().toLowerCase();

    return pengajuanList
      .filter((item) => item.status !== "ditolak")
      .some(
        (item) =>
          item.raw_ocr_text &&
          item.raw_ocr_text.trim().toLowerCase() === normalizedNew,
      );
  };

  // Upload file ke Supabase Storage (Arsip > Document)
  const uploadToArsipStorage = async (file, fileNamePrefix) => {
    const ext = file.name ? file.name.split(".").pop() : "jpg";
    const safeName = file.name
      ? file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_")
      : fileNamePrefix;
    const filePath = `${profile.nim}/${fileNamePrefix}_${safeName}_${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from("sertifikat_arsip")
      .upload(filePath, file);
    if (error) throw error;

    const { data } = supabase.storage
      .from("sertifikat_arsip")
      .getPublicUrl(filePath);
    return data.publicUrl;
  };

  // --- OPSI 1: SCAN KAMERA + OCR ---
  const startCamera = async () => {
    setActiveTool("scan");
    setCameraActive(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch (err) {
      alert("Izin kamera ditolak atau tidak tersedia: " + err.message);
      setCameraActive(false);
    }
  };

  const captureAndProcessScan = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    setProcessing(true);

    const canvas = canvasRef.current;
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    canvas.getContext("2d").drawImage(videoRef.current, 0, 0);

    const stream = videoRef.current.srcObject;
    stream?.getTracks().forEach((track) => track.stop());
    setCameraActive(false);

    canvas.toBlob(async (blob) => {
      try {
        const file = new File([blob], "scan_sertifikat.jpg", {
          type: "image/jpeg",
        });
        const rawText = await extractTextFromImage(file);

        // Cek duplikat isi teks hasil scan (mengabaikan yang statusnya 'ditolak')
        if (isDuplicateOcrText(rawText)) {
          alert(
            "Ditolak: Anda sudah pernah mengupload atau memindai sertifikat ini sebelumnya!",
          );
          setProcessing(false);
          return;
        }

        const fileUrl = await uploadToArsipStorage(file, "scan");
        const matchedRule = matchOcrWithRules(rawText, aturanList);

        if (matchedRule) {
          await supabase.from("pengajuan_skkm").insert({
            user_id: profile.id,
            nama_kegiatan: `Hasil Scan: ${matchedRule.kategori}`,
            kategori: matchedRule.kategori,
            tingkat: matchedRule.tingkat,
            peran: matchedRule.peran,
            bobot: matchedRule.bobot,
            metode_input: "scan",
            file_url: fileUrl,
            raw_ocr_text: rawText,
            status: "disetujui",
          });
          alert(
            `Scan Berhasil! Terdeteksi: ${matchedRule.kategori} (${matchedRule.bobot} Poin) & tersimpan di Arsip.`,
          );
        } else {
          await supabase.from("pengajuan_skkm").insert({
            user_id: profile.id,
            nama_kegiatan: "Sertifikat Scan (Perlu Verifikasi)",
            metode_input: "scan",
            file_url: fileUrl,
            raw_ocr_text: rawText,
            status: "menunggu_verifikasi",
          });
          alert(
            "Pola sertifikat belum terbaca otomatis oleh OCR. Dokumen telah dikirim ke Verifikator untuk pengecekan manual.",
          );
        }
        fetchAllData();
        setActiveTool(null);
      } catch (err) {
        alert("Error saat memproses scan: " + err.message);
      } finally {
        setProcessing(false);
      }
    }, "image/jpeg");
  };

  // --- OPSI 2: UPLOAD FILE PDF + OCR ---
  const handlePdfUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.type !== "application/pdf") {
      alert(
        "Format file wajib PDF! Silakan konversi sertifikat Anda ke PDF terlebih dahulu.",
      );
      e.target.value = "";
      return;
    }

    // Tolak jika file yang sama sudah pernah diupload (kecuali berstatus 'ditolak')
    if (isDuplicateFile(file)) {
      alert("Ditolak: Anda sudah pernah mengupload file ini sebelumnya!");
      e.target.value = "";
      return;
    }

    setProcessing(true);
    try {
      const rawText = await extractTextFromPDF(file);

      // Cek juga isi teks PDF jika file direname tapi isinya persis sama
      if (isDuplicateOcrText(rawText)) {
        alert(
          "Ditolak: Isi sertifikat PDF ini sudah pernah Anda upload sebelumnya!",
        );
        e.target.value = "";
        setProcessing(false);
        return;
      }

      const fileUrl = await uploadToArsipStorage(file, "pdf");
      const matchedRule = matchOcrWithRules(rawText, aturanList);

      if (matchedRule) {
        await supabase.from("pengajuan_skkm").insert({
          user_id: profile.id,
          nama_kegiatan: file.name.replace(".pdf", ""),
          kategori: matchedRule.kategori,
          tingkat: matchedRule.tingkat,
          peran: matchedRule.peran,
          bobot: matchedRule.bobot,
          metode_input: "upload_pdf",
          file_url: fileUrl,
          raw_ocr_text: rawText,
          status: "disetujui",
        });
        alert(
          `PDF Berhasil Dipindai! Kategori: ${matchedRule.kategori} (+${matchedRule.bobot} Poin).`,
        );
      } else {
        await supabase.from("pengajuan_skkm").insert({
          user_id: profile.id,
          nama_kegiatan: file.name.replace(".pdf", ""),
          metode_input: "upload_pdf",
          file_url: fileUrl,
          raw_ocr_text: rawText,
          status: "menunggu_verifikasi",
        });
        alert(
          "Teks PDF tidak cocok dengan pola otomatis. File diteruskan ke Verifikator & disimpan di Arsip.",
        );
      }
      fetchAllData();
      setActiveTool(null);
    } catch (err) {
      alert("Gagal memproses PDF: " + err.message);
    } finally {
      setProcessing(false);
      e.target.value = "";
    }
  };

  // --- OPSI 3: KALKULATOR MANUAL + VALIDASI FILE SERTIFIKAT ---
  const uniqueKategori = [...new Set(aturanList.map((a) => a.kategori))];
  const filteredTingkat = [
    ...new Set(
      aturanList
        .filter((a) => a.kategori === manualKategori)
        .map((a) => a.tingkat),
    ),
  ];
  const filteredPeran = aturanList
    .filter((a) => a.kategori === manualKategori && a.tingkat === manualTingkat)
    .sort((a, b) => b.bobot - a.bobot);
  const selectedRuleManual = filteredPeran.find((a) => a.peran === manualPeran);

  const [ocrAutoStatus, setOcrAutoStatus] = useState("");
  const [cachedOcrText, setCachedOcrText] = useState("");

  const handleFileAutoDetect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (isDuplicateFile(file)) {
      alert("Ditolak: Anda sudah pernah mengupload file ini sebelumnya!");
      e.target.value = "";
      return;
    }

    if (file.size < 5000) {
      alert("File sertifikat tidak valid atau terlalu kecil.");
      e.target.value = "";
      return;
    }

    setManualFile(file);
    setProcessing(true);
    setOcrAutoStatus("Memindai isi sertifikat dengan OCR...");

    try {
      const rawText =
        file.type === "application/pdf"
          ? await extractTextFromPDF(file)
          : await extractTextFromImage(file);

      if (isDuplicateOcrText(rawText)) {
        alert(
          "Ditolak: Isi sertifikat ini sudah pernah Anda upload sebelumnya!",
        );
        setManualFile(null);
        setOcrAutoStatus("");
        e.target.value = "";
        setProcessing(false);
        return;
      }

      setCachedOcrText(rawText);

      // Isi otomatis nama kegiatan dari nama file jika masih kosong
      if (!manualKegiatan.trim()) {
        setManualKegiatan(file.name.replace(/\.[^/.]+$/, ""));
      }

      // Coba cocokkan otomatis dengan aturan SKKM
      const matchedRule = matchOcrWithRules(rawText, aturanList);
      if (matchedRule) {
        setManualKategori(matchedRule.kategori);
        setManualTingkat(matchedRule.tingkat);
        setManualPeran(matchedRule.peran);
        setOcrAutoStatus(
          `OCR Terdeteksi Otomatis: ${matchedRule.kategori} — ${matchedRule.tingkat} (${matchedRule.peran} / +${matchedRule.bobot} Poin). Silakan cek lalu klik Simpan.`,
        );
      } else {
        setOcrAutoStatus(
          "Pola otomatis belum terbaca penuh oleh OCR. Silakan pilih Kategori, Tingkat, dan Peran secara manual di bawah.",
        );
      }
    } catch (err) {
      setOcrAutoStatus(
        "Gagal membaca teks otomatis, silakan isi pilihan secara manual.",
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!selectedRuleManual || !manualFile) {
      alert(
        "Lengkapi pilihan kategori/tingkat/peran dan wajib lampirkan file sertifikat asli!",
      );
      return;
    }

    // 1. Tolak jika file yang sama sudah pernah diupload (kecuali berstatus 'ditolak')
    if (isDuplicateFile(manualFile)) {
      alert("Ditolak: Anda sudah pernah mengupload file ini sebelumnya!");
      return;
    }

    setProcessing(true);
    try {
      if (manualFile.size < 5000) {
        alert(
          "Validasi Gagal: File sertifikat tidak valid atau rusak. Silakan input ulang dengan file asli.",
        );
        setProcessing(false);
        return;
      }

      // 2. Ekstrak teks asli dari file sertifikat (PDF atau Gambar) dengan OCR
      const rawText =
        manualFile.type === "application/pdf"
          ? await extractTextFromPDF(manualFile)
          : await extractTextFromImage(manualFile);

      const lowerText = rawText.toLowerCase();

      // 3. Cek duplikat isi sertifikat (kecuali berstatus 'ditolak')
      if (isDuplicateOcrText(rawText)) {
        alert(
          "Ditolak: Isi sertifikat ini sudah pernah Anda upload sebelumnya!",
        );
        setProcessing(false);
        return;
      }

      // 4. Validasi Anti-Sabotase: Cocokkan peran yang dipilih dengan teks asli sertifikat
      const selectedRoleLower = selectedRuleManual.peran.toLowerCase();
      const roleKeywords = selectedRoleLower
        .split(/[\s/()]+/)
        .filter((word) => word.length > 2 && word !== "dan" && word !== "atau");

      const isRoleMatched = roleKeywords.some((keyword) =>
        lowerText.includes(keyword),
      );

      // Deteksi indikasi manipulasi jika memilih jabatan tinggi tapi tertulis "peserta"
      const claimsHighRole =
        selectedRoleLower.includes("ketua") ||
        selectedRoleLower.includes("juara") ||
        selectedRoleLower.includes("narasumber") ||
        selectedRoleLower.includes("pemateri") ||
        selectedRoleLower.includes("penyaji");
      const isActuallyParticipant =
        lowerText.includes("peserta") && !lowerText.includes("ketua");

      const fileUrl = await uploadToArsipStorage(manualFile, "manual");

      if (!isRoleMatched || (claimsHighRole && isActuallyParticipant)) {
        // Jangan langsung beri poin! Masukkan ke antrean verifikasi manual Admin
        await supabase.from("pengajuan_skkm").insert({
          user_id: profile.id,
          nama_kegiatan: manualKegiatan,
          kategori: selectedRuleManual.kategori,
          tingkat: selectedRuleManual.tingkat,
          peran: selectedRuleManual.peran,
          bobot: selectedRuleManual.bobot,
          metode_input: "manual",
          file_url: fileUrl,
          raw_ocr_text: rawText,
          status: "menunggu_verifikasi",
        });

        alert(
          `Peringatan Validasi: Peran "${selectedRuleManual.peran}" tidak terdeteksi cocok pada isi sertifikat! ` +
            `Poin belum ditambahkan dan dokumen diteruskan ke Verifikator/Admin untuk pemeriksaan manual.`,
        );
      } else {
        // Cocok dengan isi sertifikat -> Langsung setujui & tambah poin
        await supabase.from("pengajuan_skkm").insert({
          user_id: profile.id,
          nama_kegiatan: manualKegiatan,
          kategori: selectedRuleManual.kategori,
          tingkat: selectedRuleManual.tingkat,
          peran: selectedRuleManual.peran,
          bobot: selectedRuleManual.bobot,
          metode_input: "upload_ocr",
          file_url: fileUrl,
          raw_ocr_text: rawText,
          status: "disetujui",
        });

        alert(
          `Validasi OCR Berhasil! Peran "${selectedRuleManual.peran}" terverifikasi pada sertifikat. ` +
            `Total Poin Ditambahkan: +${selectedRuleManual.bobot} Poin.`,
        );
      }

      setManualKegiatan("");
      setManualKategori("");
      setManualTingkat("");
      setManualPeran("");
      setManualFile(null);
      setActiveTool(null);
      fetchAllData();
    } catch (err) {
      alert("Gagal memvalidasi data manual: " + err.message);
    } finally {
      setProcessing(false);
    }
  };

  const totalPoin = pengajuanList
    .filter((item) => item.status === "disetujui")
    .reduce((sum, item) => sum + item.bobot, 0);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Navbar dengan Logo TrackPNB */}
      <nav className="flex items-center justify-between px-6 py-3.5 text-white bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-12 h-12 overflow-hidden rounded-lg shrink-0">
            <img
              src="/logo track pnb.jpeg"
              alt="Logo TrackPNB"
              className="object-cover w-full h-full scale-150 mix-blend-lighten"
            />
          </div>
          <span className="text-xl font-bold tracking-tight">TrackPNB</span>
          <span className="ml-1 text-xs bg-blue-600 px-2.5 py-0.5 rounded-md font-medium">
            {profile.nama} ({profile.nim})
          </span>
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={() => setActiveTab("hero")}
            className={`text-sm ${
              activeTab === "hero"
                ? "text-blue-400 font-semibold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Dashboard
          </button>
          <button
            onClick={() => setActiveTab("arsip")}
            className={`text-sm flex items-center gap-1 ${
              activeTab === "arsip"
                ? "text-blue-400 font-semibold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <FolderOpen className="w-4 h-4" /> Arsip &gt; Document
          </button>
          <button
            onClick={onLogout}
            className="text-xs bg-red-600 px-3 py-1.5 rounded hover:bg-red-700 font-medium"
          >
            Keluar
          </button>
        </div>
      </nav>

      {/* Banner Pengumuman Peraturan Terbaru */}
      {latestAnnouncement && (
        <div className="px-6 py-3 text-sm border-b bg-amber-50 border-amber-200 text-amber-950">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                <p className="font-medium truncate">
                  <span className="font-bold text-amber-800">
                    Info Pedoman SKKM:{" "}
                  </span>
                  {latestAnnouncement.pesan.split("\n")[0]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpandAnnouncement(!expandAnnouncement)}
                className="flex items-center gap-1 px-3 py-1 text-xs font-semibold transition rounded-lg bg-amber-200/80 hover:bg-amber-300 text-amber-900 shrink-0"
              >
                {expandAnnouncement ? (
                  <>
                    Tutup <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Lihat Rincian <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>

            {expandAnnouncement && (
              <div className="p-4 mt-3 text-xs leading-relaxed whitespace-pre-line bg-white border shadow-sm rounded-xl border-amber-200 text-slate-700">
                {latestAnnouncement.pesan}
              </div>
            )}
          </div>
        </div>
      )}

      <main className="max-w-5xl p-6 mx-auto">
        {/* Ringkasan Progres Poin SKKM */}
        <div className="flex flex-col items-center justify-between gap-4 p-6 mb-6 bg-white border shadow-sm rounded-xl md:flex-row">
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">
              {profile.jurusan} — {profile.prodi}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-800">
              Total Poin Terkumpul:{" "}
              <span className="text-blue-600">{totalPoin}</span> / {TARGET_SKKM}{" "}
              Poin
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {totalPoin >= TARGET_SKKM
                ? "Selamat! Target poin minimal SKKM sudah terpenuhi."
                : `Kekurangan ${TARGET_SKKM - totalPoin} poin lagi untuk memenuhi syarat kelulusan.`}
            </p>
          </div>
          <div className="w-full md:w-64">
            <div className="w-full h-3 rounded-full bg-slate-200">
              <div
                className="h-3 transition-all bg-blue-600 rounded-full"
                style={{
                  width: `${Math.min((totalPoin / TARGET_SKKM) * 100, 100)}%`,
                }}
              ></div>
            </div>
          </div>
        </div>

        {activeTab === "hero" ? (
          <>
            {/* HERO MENU: 2 OPSI UTAMA */}
            <h3 className="mb-3 text-lg font-bold text-slate-800">
              Pilih Metode Input Sertifikat SKKM
            </h3>
            <div className="grid grid-cols-1 gap-4 mb-8 md:grid-cols-2">
              <button
                onClick={startCamera}
                className="p-6 text-left transition bg-white border-2 border-transparent shadow-sm hover:border-blue-600 rounded-xl"
              >
                <Camera className="w-8 h-8 mb-3 text-blue-600" />
                <h4 className="font-bold text-slate-800">
                  1. Scan Kamera (OCR)
                </h4>
                <p className="mt-1 text-xs text-slate-500">
                  Foto sertifikat fisik secara langsung untuk dibaca otomatis
                  oleh sistem OCR.
                </p>
              </button>

              <button
                onClick={() => setActiveTool("upload_klaim")}
                className="p-6 text-left transition bg-white border-2 border-transparent shadow-sm hover:border-emerald-600 rounded-xl"
              >
                <FileUp className="w-8 h-8 mb-3 text-emerald-600" />
                <h4 className="font-bold text-slate-800">
                  2. Upload Sertifikat &amp; Klaim Poin (OCR + Manual)
                </h4>
                <p className="mt-1 text-xs text-slate-500">
                  Unggah file PDF/gambar sertifikat untuk deteksi poin otomatis
                  atau pilih kategori secara manual dengan validasi
                  anti-sabotase.
                </p>
              </button>
            </div>

            {/* AREA KERJA SESUAI OPSI HERO YANG DIPILIH */}
            {activeTool === "scan" && (
              <div className="p-6 mb-6 bg-white border shadow rounded-xl">
                <h4 className="mb-3 font-bold text-slate-800">
                  Kamera Pemindai Sertifikat
                </h4>
                {cameraActive && (
                  <div className="space-y-4">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full bg-black rounded-lg max-h-80"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                    <button
                      onClick={captureAndProcessScan}
                      disabled={processing}
                      className="bg-blue-600 text-white px-5 py-2.5 rounded-lg font-semibold text-sm"
                    >
                      {processing
                        ? "Memindai Teks OCR..."
                        : "Ambil Foto & Hitung Poin"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTool === "upload_klaim" && (
              <form
                onSubmit={handleManualSubmit}
                className="p-6 mb-6 space-y-4 bg-white border shadow rounded-xl"
              >
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-800">
                    Upload Sertifikat &amp; Kalkulator Klaim (OCR +
                    Anti-Sabotase)
                  </h4>
                  <span className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg">
                    Auto-OCR + Validasi Peran
                  </span>
                </div>

                {/* Langkah 1: Upload File Dulu agar OCR Bisa Mengisi Otomatis */}
                <div className="p-4 border-2 border-dashed rounded-xl border-slate-300 bg-slate-50">
                  <label className="block mb-1 text-xs font-bold text-slate-700">
                    1. Unggah File Sertifikat Asli (PDF atau Gambar JPG/PNG)
                  </label>
                  <input
                    type="file"
                    required
                    accept=".pdf,image/*"
                    disabled={processing}
                    onChange={handleFileAutoDetect}
                    className="block w-full text-sm font-medium text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white hover:file:bg-emerald-700"
                  />
                  {ocrAutoStatus && (
                    <p className="mt-2.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 px-3 py-2 rounded-lg">
                      {ocrAutoStatus}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block mb-1 text-xs font-semibold text-slate-600">
                    2. Nama Kegiatan / Sertifikat
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Otomatis terisi dari nama file atau ketik nama kegiatan..."
                    value={manualKegiatan}
                    onChange={(e) => setManualKegiatan(e.target.value)}
                    className="w-full px-3 py-2 text-sm border rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="block mb-1 text-xs font-semibold text-slate-600">
                      3. Kategori Kegiatan
                    </label>
                    <select
                      required
                      value={manualKategori}
                      onChange={(e) => {
                        setManualKategori(e.target.value);
                        setManualTingkat("");
                        setManualPeran("");
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border rounded-lg"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {uniqueKategori.map((kat) => (
                        <option key={kat} value={kat}>
                          {kat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block mb-1 text-xs font-semibold text-slate-600">
                      4. Tingkat
                    </label>
                    <select
                      required
                      disabled={!manualKategori}
                      value={manualTingkat}
                      onChange={(e) => {
                        setManualTingkat(e.target.value);
                        setManualPeran("");
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border rounded-lg disabled:bg-slate-100"
                    >
                      <option value="">-- Pilih Tingkat --</option>
                      {filteredTingkat.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block mb-1 text-xs font-semibold text-slate-600">
                      5. Sebagai Apa (Peran/Jabatan)
                    </label>
                    <select
                      required
                      disabled={!manualTingkat}
                      value={manualPeran}
                      onChange={(e) => setManualPeran(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border rounded-lg disabled:bg-slate-100"
                    >
                      <option value="">-- Pilih Peran --</option>
                      {filteredPeran.map((p) => (
                        <option key={p.id} value={p.peran}>
                          {p.peran} ({p.bobot} Poin)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedRuleManual && (
                  <div className="p-3 text-sm border rounded-lg text-emerald-900 border-emerald-200 bg-emerald-50">
                    Estimasi Nilai Didapat:{" "}
                    <strong>{selectedRuleManual.bobot} Poin SKKM</strong>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={processing || !manualFile}
                  className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-sm font-semibold"
                >
                  {processing
                    ? "Memproses & Memvalidasi..."
                    : "Validasi & Simpan Poin"}
                </button>
              </form>
            )}
          </>
        ) : (
          /* TAB ARSIP > DOCUMENT */
          <div className="p-6 bg-white border shadow-sm rounded-xl">
            <h3 className="mb-4 text-lg font-bold text-slate-800">
              Arsip &gt; Document Sertifikat Saya
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-3">Nama Kegiatan</th>
                    <th className="p-3">Kategori &amp; Peran</th>
                    <th className="p-3">Metode</th>
                    <th className="p-3">Poin</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Dokumen</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {pengajuanList.map((item) => (
                    <tr key={item.id}>
                      <td className="p-3 font-medium">{item.nama_kegiatan}</td>
                      <td className="p-3 text-xs text-slate-500">
                        {item.kategori
                          ? `${item.kategori} (${item.tingkat} - ${item.peran})`
                          : "Menunggu klasifikasi"}
                      </td>
                      <td className="p-3 text-xs uppercase">
                        {item.metode_input}
                      </td>
                      <td className="p-3 font-bold text-blue-600">
                        +{item.bobot}
                      </td>
                      <td className="p-3">
                        {item.status === "disetujui" && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-emerald-100 text-emerald-700">
                            <CheckCircle className="w-3 h-3" /> Valid
                          </span>
                        )}
                        {item.status === "menunggu_verifikasi" && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-amber-100 text-amber-700">
                            <Clock className="w-3 h-3" /> Cek Verifikator
                          </span>
                        )}
                        {item.status === "ditolak" && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-700 bg-red-100 rounded">
                            <AlertCircle className="w-3 h-3" /> Ditolak
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        {item.file_url && (
                          <a
                            href={item.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-blue-600 underline"
                          >
                            Lihat File
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
