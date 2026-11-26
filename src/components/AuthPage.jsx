import { useState } from "react";
import { supabase } from "../supabaseClient";

export default function AuthPage({ onAuthSuccess }) {
  const [roleTab, setRoleTab] = useState("mahasiswa"); // 'mahasiswa' | 'admin'
  const [isRegister, setIsRegister] = useState(false);
  const [loading, setLoading] = useState(false);

  // State Mahasiswa
  const [nama, setNama] = useState("");
  const [jurusan, setJurusan] = useState("Jurusan Teknologi Informasi");
  const [prodi, setProdi] = useState("");
  const [nim, setNim] = useState("");
  const [password, setPassword] = useState("");

  // State Admin
  const [adminEmail, setAdminEmail] = useState("");

  const handleMahasiswaSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    const virtualEmail = `${nim.trim()}@student.pnb.ac.id`;

    try {
      if (isRegister) {
        localStorage.setItem("isRegistering", "true");

        const { data, error } = await supabase.auth.signUp({
          email: virtualEmail,
          password,
        });
        if (error) throw error;

        if (data.user) {
          const { error: profileError } = await supabase
            .from("profiles")
            .insert([
              {
                id: data.user.id,
                role: "mahasiswa",
                nama,
                jurusan,
                prodi,
                nim: nim.trim(),
              },
            ]);
          if (profileError) throw profileError;
        }

        await supabase.auth.signOut();
        localStorage.removeItem("isRegistering");

        setIsRegister(false);
        setPassword("");
        alert(
          "Registrasi berhasil! Silakan login menggunakan NIM dan password Anda.",
        );
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: virtualEmail,
          password,
        });
        if (error) throw error;
        onAuthSuccess(data.user);
      }
    } catch (err) {
      if (isRegister) {
        localStorage.removeItem('isRegistering');
        await supabase.auth.signOut();
      }
      alert("Gagal: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: adminEmail.trim(),
        password,
      });
      if (error) throw error;
      onAuthSuccess(data.user);
    } catch (err) {
      alert("Login Admin Gagal: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen p-4 bg-slate-900">
      <div className="w-full max-w-md p-6 bg-white shadow-xl rounded-2xl">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-slate-800">TrackPNB</h1>
          <p className="text-sm text-slate-500">
            Sistem Manajemen & Kalkulator Poin SKKM
          </p>
        </div>

        {/* Switcher Role */}
        <div className="grid grid-cols-2 p-1 mb-6 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setRoleTab("mahasiswa");
              setIsRegister(false);
            }}
            className={`py-2 text-sm font-semibold rounded-lg transition ${
              roleTab === "mahasiswa"
                ? "bg-blue-600 text-white shadow"
                : "text-slate-600"
            }`}
          >
            Mahasiswa
          </button>
          <button
            type="button"
            onClick={() => setRoleTab("admin")}
            className={`py-2 text-sm font-semibold rounded-lg transition ${
              roleTab === "admin"
                ? "bg-blue-600 text-white shadow"
                : "text-slate-600"
            }`}
          >
            Admin / Verifikator
          </button>
        </div>

        {roleTab === "mahasiswa" ? (
          <form onSubmit={handleMahasiswaSubmit} className="space-y-4">
            {isRegister && (
              <>
                <input
                  type="text"
                  placeholder="Nama Lengkap"
                  required
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  className="w-full px-4 py-2.5 border rounded-xl text-sm"
                />
                <select
                  value={jurusan}
                  onChange={(e) => setJurusan(e.target.value)}
                  className="w-full px-4 py-2.5 border rounded-xl text-sm bg-white"
                >
                  <option>Jurusan Teknologi Informasi</option>
                  <option>Jurusan Teknik Elektro</option>
                  <option>Jurusan Teknik Mesin</option>
                  <option>Jurusan Teknik Sipil</option>
                  <option>Jurusan Akuntansi</option>
                  <option>Jurusan Administrasi Bisnis</option>
                  <option>Jurusan Pariwisata</option>
                </select>
                <input
                  type="text"
                  placeholder="Program Studi (contoh: D4 TRPL)"
                  required
                  value={prodi}
                  onChange={(e) => setProdi(e.target.value)}
                  className="w-full px-4 py-2.5 border rounded-xl text-sm"
                />
              </>
            )}

            <input
              type="text"
              placeholder="NIM Mahasiswa"
              required
              value={nim}
              onChange={(e) => setNim(e.target.value)}
              className="w-full px-4 py-2.5 border rounded-xl text-sm"
            />
            <input
              type="password"
              placeholder="Password (minimal 6 karakter)"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 border rounded-xl text-sm"
            />

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-xl transition"
            >
              {loading
                ? "Memproses..."
                : isRegister
                  ? "Daftar Akun"
                  : "Login Mahasiswa"}
            </button>

            <p className="pt-2 text-xs text-center text-slate-500">
              {isRegister ? "Sudah punya akun?" : "Belum punya akun?"}{" "}
              <button
                type="button"
                onClick={() => setIsRegister(!isRegister)}
                className="font-semibold text-blue-600 hover:underline"
              >
                {isRegister ? "Login di sini" : "Daftar sekarang"}
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={handleAdminSubmit} className="space-y-4">
            <input
              type="email"
              placeholder="Email Admin PNB"
              required
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="w-full px-4 py-2.5 border rounded-xl text-sm"
            />
            <input
              type="password"
              placeholder="Password Admin"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 border rounded-xl text-sm"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-slate-800 hover:bg-slate-900 text-white font-semibold py-2.5 rounded-xl transition"
            >
              {loading ? "Memproses..." : "Login Admin"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
