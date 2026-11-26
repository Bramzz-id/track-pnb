import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import AuthPage from "./components/AuthPage";
import MahasiswaDashboard from "./components/MahasiswaDashboard";
import AdminDashboard from "./components/AdminDashboard";

export default function App() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadUserProfile = async (user) => {
    // Abaikan sesi sementara saat proses pendaftaran akun baru sedang berjalan
    if (localStorage.getItem("isRegistering") === "true") {
      return;
    }
    
    if (!user) {
      setProfile(null);
      setLoading(false);
      return;
    }

    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (data) {
      setProfile(data);
    } else if (user.email && user.email.endsWith("@student.pnb.ac.id")) {
      // Fallback jika akun mahasiswa baru saja daftar dan profil sedang disimpan
      const nimFromEmail = user.email.split("@")[0];
      setProfile({
        id: user.id,
        role: "mahasiswa",
        nama: "Mahasiswa PNB",
        nim: nimFromEmail,
        jurusan: "Politeknik Negeri Bali",
        prodi: "-",
      });
    } else {
      // Akun non-student (dibuat manual di Supabase Auth) dikenali sebagai Admin
      setProfile({ id: user.id, role: "admin", nama: "Admin PNB" });
    }
    setLoading(false);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      loadUserProfile(session?.user);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        loadUserProfile(session?.user);
      }
    );

    return () => listener.subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setProfile(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-slate-600">
        Memuat TrackPNB...
      </div>
    );
  }

  if (!profile) {
    return <AuthPage onAuthSuccess={loadUserProfile} />;
  }

  if (profile.role === "admin") {
    return <AdminDashboard onLogout={handleLogout} />;
  }

  return <MahasiswaDashboard profile={profile} onLogout={handleLogout} />;
}