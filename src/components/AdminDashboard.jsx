import { useState, useEffect } from "react";
import { supabase } from "../supabaseClient";

export default function AdminDashboard({ onLogout }) {
  const [aturanList, setAturanList] = useState([]);
  const [antreanVerifikasi, setAntreanVerifikasi] = useState([]);
  const [pesanPengumuman, setPesanPengumuman] = useState("");
  const [selectedRules, setSelectedRules] = useState({});

  const fetchAdminData = async () => {
    const { data: rules } = await supabase
      .from("aturan_skkm")
      .select("*")
      .order("id");
    if (rules) setAturanList(rules);

    const { data: pending } = await supabase
      .from("pengajuan_skkm")
      .select("*, profiles(nama, nim)")
      .eq("status", "menunggu_verifikasi")
      .order("created_at", { ascending: true });
    if (pending) setAntreanVerifikasi(pending);
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  // Fungsi Tolak Pengajuan
  const handleRejectPending = async (pengajuanId) => {
    const yakin = window.confirm(
      "Yakin ingin menolak pengajuan sertifikat ini? Mahasiswa akan dapat mengunggah ulang file yang benar."
    );
    if (!yakin) return;

    const { error } = await supabase
      .from("pengajuan_skkm")
      .update({ status: "ditolak", bobot: 0 })
      .eq("id", pengajuanId);

    if (error) {
      alert("Gagal menolak pengajuan: " + error.message);
    } else {
      alert("Pengajuan telah ditolak.");
      setSelectedRules((prev) => {
        const copy = { ...prev };
        delete copy[pengajuanId];
        return copy;
      });
      fetchAdminData();
    }
  };

  // Upload File Peraturan Poin (Format CSV: kategori;tingkat;peran;bobot;keywords)
  const handleRuleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const text = await file.text();
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    // Lewati baris header pertama
    const newRules = lines.slice(1).map((line) => {
      const [kategori, tingkat, peran, bobot, keywords] = line.split(";");
      return {
        kategori: kategori?.trim(),
        tingkat: tingkat?.trim(),
        peran: peran?.trim(),
        bobot: parseInt(bobot?.trim(), 10) || 1,
        keywords: keywords?.trim().toLowerCase(),
      };
    });

    if (newRules.length > 0) {
      const { error } = await supabase.from("aturan_skkm").insert(newRules);
      if (error) {
        alert("Gagal import aturan: " + error.message);
        return;
      }

      // Otomatis umumkan pembaruan peraturan ke seluruh mahasiswa
      await supabase.from("pengumuman_aturan").insert({
        pesan: `Admin telah memperbarui ${newRules.length} aturan poin & pola OCR SKKM baru (${new Date().toLocaleDateString("id-ID")}).`,
      });

      alert(
        "File peraturan berhasil diunggah ke sistem OCR dan diumumkan ke seluruh mahasiswa!"
      );
      fetchAdminData();
    }
  };

  const handleBroadcastManual = async (e) => {
    e.preventDefault();
    if (!pesanPengumuman.trim()) return;
    await supabase
      .from("pengumuman_aturan")
      .insert({ pesan: pesanPengumuman.trim() });
    alert("Pengumuman disiarkan ke seluruh mahasiswa!");
    setPesanPengumuman("");
  };

  const handleApprovePending = async (id, ruleId) => {
    const selectedRule = aturanList.find((r) => r.id === parseInt(ruleId, 10));
    if (!selectedRule) return;

    const { error } = await supabase
      .from("pengajuan_skkm")
      .update({
        kategori: selectedRule.kategori,
        tingkat: selectedRule.tingkat,
        peran: selectedRule.peran,
        bobot: selectedRule.bobot,
        status: "disetujui",
      })
      .eq("id", id);

    if (error) {
      alert("Gagal menyetujui pengajuan: " + error.message);
      return;
    }

    alert("Sertifikat berhasil diverifikasi dan poin masuk ke akun mahasiswa.");
    fetchAdminData();
  };

  // Hilangkan duplikat kombinasi (kategori + tingkat + peran) lalu kelompokkan per kategori
  const uniqueAturan = aturanList.filter(
    (item, index, self) =>
      index ===
      self.findIndex(
        (t) =>
          t.kategori === item.kategori &&
          t.tingkat === item.tingkat &&
          t.peran === item.peran
      )
  );

  const groupedAturan = uniqueAturan.reduce((acc, item) => {
    if (!acc[item.kategori]) acc[item.kategori] = [];
    acc[item.kategori].push(item);
    return acc;
  }, {});

  return (
    <div className="min-h-screen bg-slate-100">
      <nav className="flex items-center justify-between px-6 py-4 text-white bg-slate-900">
        <span className="text-lg font-bold">
          TrackPNB — Admin &amp; Verifikator Panel
        </span>
        <button
          onClick={onLogout}
          className="text-xs bg-red-600 px-3 py-1.5 rounded hover:bg-red-700"
        >
          Keluar
        </button>
      </nav>

      <main className="max-w-5xl p-6 mx-auto space-y-6">
        {/* 1. Upload File Peraturan Poin untuk OCR */}
        <div className="p-6 bg-white border shadow-sm rounded-xl">
          <h3 className="mb-2 font-bold text-slate-800">
            Upload File Peraturan Poin &amp; Pola OCR (.csv)
          </h3>
          <p className="mb-3 text-xs text-slate-500">
            Format wajib dipisah titik koma (<code>;</code>):{" "}
            <code>kategori;tingkat;peran;bobot;kata_kunci_1,kata_kunci_2</code>
          </p>
          <input
            type="file"
            accept=".csv,.txt"
            onChange={handleRuleFileUpload}
            className="text-sm"
          />
        </div>

        {/* 2. Siarkan Pengumuman Manual */}
        <form
          onSubmit={handleBroadcastManual}
          className="p-6 space-y-3 bg-white border shadow-sm rounded-xl"
        >
          <h3 className="font-bold text-slate-800">
            Siarkan Pengumuman &amp; Pedoman SKKM ke Mahasiswa
          </h3>
          <textarea
            rows={4}
            placeholder="Tulis pengumuman atau panduan rincian poin SKKM untuk mahasiswa..."
            value={pesanPengumuman}
            onChange={(e) => setPesanPengumuman(e.target.value)}
            className="w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
            >
              Umumkan ke Mahasiswa
            </button>
          </div>
        </form>

        {/* 3. Antrean Verifikasi (Fallback jika Scan OCR Gagal / Manipulasi Peran) */}
        <div className="p-6 bg-white border shadow-sm rounded-xl">
          <h3 className="mb-4 font-bold text-slate-800">
            Antrean Verifikasi Sertifikat ({antreanVerifikasi.length})
          </h3>
          {antreanVerifikasi.length === 0 ? (
            <p className="text-sm text-slate-500">
              Tidak ada antrean verifikasi saat ini.
            </p>
          ) : (
            <div className="space-y-3">
              {antreanVerifikasi.map((item) => {
                const chosenRuleId = selectedRules[item.id] || "";
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-4 p-4 border rounded-lg md:flex-row md:items-center"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-800">
                        {item.profiles?.nama} ({item.profiles?.nim})
                      </p>
                      {item.kategori && (
                        <p className="text-xs font-medium text-amber-700">
                          Klaim Mahasiswa: {item.kategori} — {item.tingkat} (
                          {item.peran} / {item.bobot} Poin)
                        </p>
                      )}
                      <p className="text-xs text-slate-500">
                        Teks terbaca OCR: "{item.raw_ocr_text?.slice(0, 100)}
                        ..."
                      </p>
                      <a
                        href={item.file_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs font-medium text-blue-600 underline"
                      >
                        Buka File Sertifikat
                      </a>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={chosenRuleId}
                        onChange={(e) =>
                          setSelectedRules((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        className="max-w-xs px-3 py-2 text-sm bg-white border rounded-xl"
                      >
                        <option value="" disabled>
                          -- Pilih Kategori &amp; Peran --
                        </option>
                        {Object.entries(groupedAturan).map(
                          ([kategori, items]) => (
                            <optgroup key={kategori} label={kategori}>
                              {items.map((rule) => (
                                <option key={rule.id} value={rule.id}>
                                  {rule.tingkat} — {rule.peran} ({rule.bobot}{" "}
                                  Poin)
                                </option>
                              ))}
                            </optgroup>
                          )
                        )}
                      </select>

                      <button
                        type="button"
                        disabled={!chosenRuleId}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Pastikan kategori dan peran sudah sesuai dengan file sertifikat. Setujui pengajuan ini?"
                            )
                          ) {
                            handleApprovePending(item.id, chosenRuleId);
                            setSelectedRules((prev) => {
                              const copy = { ...prev };
                              delete copy[item.id];
                              return copy;
                            });
                          }
                        }}
                        className="px-4 py-2 text-sm font-semibold text-white transition rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Setujui
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRejectPending(item.id)}
                        className="px-3 py-2 text-sm font-semibold text-red-700 transition bg-red-100 rounded-xl hover:bg-red-200"
                      >
                        Tolak
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}