import React, { useEffect, useState } from 'react';
import { CheckCircle2, Settings, ShieldCheck, Users, Activity } from 'lucide-react';
import { apiFetch, formatPlafonLabel, formatRp } from '../lib/api';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, PolicyConfig, UserRole } from '../types';

interface UserRow {
  id_user: number;
  username: string;
  role: UserRole;
  status_akun: 'Aktif' | 'Non-Aktif';
  nama: string;
}

interface LogRow {
  id_log: number;
  username: string;
  role: string;
  aktivitas: string;
  waktu_aktivitas: string;
  keterangan: string;
  kategori: string;
  referensi_id: string | null;
  nominal_perubahan: number;
}

interface PegawaiRow {
  nip: string;
  nama: string;
  nama_dept: string;
  jabatan: string;
  status_pegawai: 'Aktif' | 'Non-Aktif';
  gaji_bersih: number;
  potongan_berjalan: number;
  no_anggota: string | null;
}

interface HakAksesLogPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  onPolicyUpdated: (p: PolicyConfig) => void;
}

export const HakAksesLogPage: React.FC<HakAksesLogPageProps> = ({ user, policy, onPolicyUpdated }) => {
  const [tab, setTab] = useState<'logs' | 'users' | 'policy' | 'pegawai'>('logs');
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [logFilter, setLogFilter] = useState('ALL');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [pegawaiList, setPegawaiList] = useState<PegawaiRow[]>([]);
  const [depts, setDepts] = useState<Array<{ kode_dept: string; nama_dept: string }>>([]);
  const [policyForm, setPolicyForm] = useState<PolicyConfig>(policy);
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'Petugas' as UserRole, nama_petugas: '' });
  const [newPegawai, setNewPegawai] = useState({
    nip: '',
    nama: '',
    tempat_lahir: 'Padang',
    tgl_lahir: '1996-05-15',
    jenis_kelamin: 'Laki-laki',
    alamat: '',
    no_telp: '',
    kode_dept: 'DEPT-IT',
    jabatan: '',
    gaji_bersih: '8000000',
    potongan_berjalan: '0',
    email: '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editUserRole, setEditUserRole] = useState<UserRole>('Petugas');
  const [editUserPassword, setEditUserPassword] = useState('');

  // Edit Pegawai Modal
  const [editingPegawai, setEditingPegawai] = useState<PegawaiRow | null>(null);
  const [editGaji, setEditGaji] = useState('0');
  const [editPotongan, setEditPotongan] = useState('0');
  const [editStatusPegawai, setEditStatusPegawai] = useState<'Aktif' | 'Non-Aktif'>('Aktif');

  useEffect(() => {
    if (msg) showFeedbackPopup('ok', msg);
  }, [msg]);

  useEffect(() => {
    if (err) showFeedbackPopup('err', err);
  }, [err]);

  useEffect(() => {
    setPolicyForm(policy);
  }, [policy]);

  useEffect(() => {
    if (!editingUser && !editingPegawai) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingUser) setEditingUser(null);
        if (editingPegawai) setEditingPegawai(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingUser, editingPegawai]);

  const loadLogs = () => {
    apiFetch<{ logs: LogRow[] }>(`/api/logs?kategori=${logFilter}`)
      .then((res) => setLogs(res.logs))
      .catch(() => {});
  };

  const loadUsers = () => {
    if (user.role !== 'Pimpinan') return;
    apiFetch<{ users: UserRow[] }>('/api/users')
      .then((res) => setUsers(res.users))
      .catch(() => {});
  };

  const loadPegawai = () => {
    if (user.role !== 'Pimpinan') return;
    apiFetch<{ pegawai: PegawaiRow[] }>('/api/pegawai')
      .then((res) => setPegawaiList(res.pegawai))
      .catch(() => {});
  };

  useEffect(() => {
    loadUsers();
    loadPegawai();
    apiFetch<{ departemen: Array<{ kode_dept: string; nama_dept: string }> }>('/api/departemen')
      .then((res) => setDepts(res.departemen))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadLogs();
  }, [logFilter]);

  const handleToggleUserStatus = async (u: UserRow) => {
    setErr(null);
    setMsg(null);
    try {
      const next = u.status_akun === 'Aktif' ? 'Non-Aktif' : 'Aktif';
      await apiFetch(`/api/users/${u.id_user}`, {
        method: 'PATCH',
        body: JSON.stringify({ status_akun: next }),
      });
      setMsg(`Status akun ${u.username} diubah menjadi ${next}.`);
      loadUsers();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setMsg(`Akun ${newUser.username} berhasil dibuat.`);
      setNewUser({ username: '', password: '', role: 'Petugas', nama_petugas: '' });
      loadUsers();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ message: string; policy: PolicyConfig }>('/api/policy', {
        method: 'PUT',
        body: JSON.stringify(policyForm),
      });
      onPolicyUpdated(res.policy);
      setMsg(res.message);
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleTogglePegawaiStatus = async (p: PegawaiRow) => {
    setErr(null);
    setMsg(null);
    try {
      const next = p.status_pegawai === 'Aktif' ? 'Non-Aktif' : 'Aktif';
      const res = await apiFetch<{ message: string }>(`/api/pegawai/${encodeURIComponent(p.nip)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status_pegawai: next }),
      });
      setMsg(res.message || `Status kepegawaian SI Personalia untuk ${p.nama} diubah menjadi ${next}.`);
      loadPegawai();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleCreatePegawai = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/pegawai', {
        method: 'POST',
        body: JSON.stringify({
          ...newPegawai,
          gaji_bersih: Number(newPegawai.gaji_bersih || 0),
          potongan_berjalan: Number(newPegawai.potongan_berjalan || 0),
        }),
      });
      setMsg(res.message);
      setNewPegawai({
        nip: '',
        nama: '',
        tempat_lahir: 'Padang',
        tgl_lahir: '1996-05-15',
        jenis_kelamin: 'Laki-laki',
        alamat: '',
        no_telp: '',
        kode_dept: 'DEPT-IT',
        jabatan: '',
        gaji_bersih: '8000000',
        potongan_berjalan: '0',
        email: '',
      });
      loadPegawai();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setErr(null);
    setMsg(null);
    try {
      const payload: { role?: UserRole; password?: string } = {};
      if (
        editingUser.id_user !== user.id_user &&
        editingUser.role !== 'Anggota' &&
        editUserRole !== editingUser.role
      ) {
        payload.role = editUserRole;
      }
      if (editUserPassword.length > 0) {
        if (editUserPassword.trim().length < 6) {
          setErr('Password baru minimal 6 karakter non-spasi.');
          return;
        }
        payload.password = editUserPassword;
      }
      if (!payload.role && !payload.password) {
        setErr('Tidak ada perubahan role atau password yang disimpan.');
        return;
      }
      const res = await apiFetch<{ message: string }>(`/api/users/${editingUser.id_user}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setMsg(res.message);
      setEditingUser(null);
      setEditUserPassword('');
      loadUsers();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleSavePegawaiEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPegawai) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch<{ message: string }>(`/api/pegawai/${encodeURIComponent(editingPegawai.nip)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status_pegawai: editStatusPegawai,
          gaji_bersih: Number(editGaji),
          potongan_berjalan: Number(editPotongan),
        }),
      });
      setMsg(res.message);
      setEditingPegawai(null);
      loadPegawai();
      loadLogs();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1E3A8A] flex items-center gap-2 tracking-tight">
            <ShieldCheck className="h-5 w-5 text-[#0369A1]" />
            Hak Akses, Log Pertukaran Antarsistem &amp; Kebijakan Koperasi
          </h1>
          <p className="text-xs text-[#475569] mt-0.5">
            Pengelolaan akun berbasis peran, jejak audit transaksi, dan konfigurasi integrasi SI Personalia &amp; SI Penggajian
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTab('logs')}
            className={`inline-flex items-center gap-1.5 rounded-md min-h-[38px] px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'logs'
                ? 'bg-[#1E3A8A] text-white'
                : 'bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#EFF4FA]'
            }`}
          >
            <Activity className="h-4 w-4" /> Log Aktivitas &amp; Integrasi
          </button>
          {user.role === 'Pimpinan' && (
            <button
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-md min-h-[38px] px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'users'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#EFF4FA]'
              }`}
            >
              <Users className="h-4 w-4" /> Manajemen Akun User
            </button>
          )}
          {user.role === 'Pimpinan' && (
            <button
              onClick={() => setTab('policy')}
              className={`inline-flex items-center gap-1.5 rounded-md min-h-[38px] px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'policy'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#EFF4FA]'
              }`}
            >
              <Settings className="h-4 w-4" /> Kebijakan Koperasi
            </button>
          )}
          {user.role === 'Pimpinan' && (
            <button
              onClick={() => setTab('pegawai')}
              className={`inline-flex items-center gap-1.5 rounded-md min-h-[38px] px-3.5 py-2 text-xs font-semibold transition ${
                tab === 'pegawai'
                  ? 'bg-[#1E3A8A] text-white'
                  : 'bg-white border border-[#CBD5E1] text-[#0F172A] hover:bg-[#EFF4FA]'
              }`}
            >
              Data SI Personalia &amp; Penggajian
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-xs text-[#1E3A8A] font-medium">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B] font-medium">
          {err}
        </div>
      )}

      {/* Tab 1: Logs */}
      {tab === 'logs' && (
        <div className="ledger-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#1E3A8A]">Log Aktivitas &amp; Log Pertukaran Data Antarsistem</h2>
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'SISTEM', 'SI_PERSONALIA', 'SI_PENGGAJIAN', 'RIWAYAT_SALDO'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setLogFilter(k)}
                  className={`rounded min-h-[34px] px-3 py-1 text-xs font-semibold transition ${
                    logFilter === k
                      ? 'bg-[#1E3A8A] text-white'
                      : 'bg-[#EFF4FA] text-[#0F172A] border border-[#CBD5E1] hover:bg-[#DCE6F2]'
                  }`}
                >
                  {k === 'ALL' ? 'Semua' : k}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-semibold text-[#334155]">
                  <th className="px-3 py-2.5">Waktu</th>
                  <th className="px-3 py-2.5">Kategori</th>
                  <th className="px-3 py-2.5">User (Role)</th>
                  <th className="px-3 py-2.5">Aktivitas</th>
                  <th className="px-3 py-2.5">Keterangan</th>
                  <th className="px-3 py-2.5 text-right">Perubahan Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE6F2]">
                {logs.map((l) => (
                  <tr key={l.id_log} className="hover:bg-[#F8FAFC]">
                    <td className="px-3 py-2 whitespace-nowrap font-ledger text-[#475569]">{l.waktu_aktivitas}</td>
                    <td className="px-3 py-2">
                      <span className="ledger-stamp bg-[#EFF4FA] text-[#0F172A] border border-[#CBD5E1]">
                        {l.kategori}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium text-[#0F172A]">{l.username} ({l.role})</td>
                    <td className="px-3 py-2 font-semibold text-[#1E3A8A]">{l.aktivitas}</td>
                    <td className="px-3 py-2 text-[#334155]">{l.keterangan}</td>
                    <td className="px-3 py-2 text-right font-semibold font-ledger tabular-nums text-[#0F172A]">
                      {l.nominal_perubahan !== 0 ? formatRp(l.nominal_perubahan) : '-'}
                    </td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-[#475569]">
                      Belum ada catatan log untuk kategori filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Users */}
      {tab === 'users' && user.role === 'Pimpinan' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 ledger-card p-6">
            <h2 className="text-sm font-bold text-[#1E3A8A] mb-4">Daftar Akun Pengguna Sistem</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-semibold text-[#334155]">
                    <th className="px-3 py-2.5">Username</th>
                    <th className="px-3 py-2.5">Nama</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE6F2]">
                  {users.map((u) => (
                    <tr key={u.id_user} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-semibold font-ledger text-[#0F172A]">{u.username}</td>
                      <td className="px-3 py-2 text-[#0F172A]">{u.nama}</td>
                      <td className="px-3 py-2 text-[#334155]">{u.role}</td>
                      <td className="px-3 py-2">
                        <span className={`ledger-stamp ${
                          u.status_akun === 'Aktif'
                            ? 'bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]'
                            : 'bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]'
                        }`}>
                          {u.status_akun}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center space-x-2 whitespace-nowrap">
                        <button
                          disabled={u.id_user === user.id_user}
                          onClick={() => handleToggleUserStatus(u)}
                          className="font-semibold text-[#1E3A8A] hover:underline disabled:text-[#475569] disabled:opacity-60 disabled:no-underline disabled:cursor-not-allowed"
                          title={u.id_user === user.id_user ? 'Tidak dapat menonaktifkan akun sendiri' : ''}
                        >
                          {u.status_akun === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          onClick={() => {
                            setEditingUser(u);
                            setEditUserRole(u.role);
                            setEditUserPassword('');
                          }}
                          className="font-semibold text-[#0369A1] hover:underline"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-[#475569]">
                        Belum ada akun pengguna terdaftar.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleCreateUser} className="ledger-card p-6 space-y-3">
            <h2 className="text-sm font-bold text-[#1E3A8A]">Tambah Akun Petugas / Pimpinan</h2>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Username *</label>
              <input
                type="text"
                className="input-editable"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Nama Lengkap *</label>
              <input
                type="text"
                className="input-editable"
                value={newUser.nama_petugas}
                onChange={(e) => setNewUser({ ...newUser, nama_petugas: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Role *</label>
              <select
                className="input-editable"
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })}
              >
                <option value="Petugas">Petugas</option>
                <option value="Pimpinan">Pimpinan</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Password *</label>
              <input
                type="password"
                className="input-editable"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-md bg-[#1E3A8A] py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition"
            >
              Buat Akun
            </button>
          </form>
        </div>
      )}

      {/* Tab 3: Policy */}
      {tab === 'policy' && (
        <form onSubmit={handleSavePolicy} className="ledger-card p-6 space-y-4 max-w-3xl">
          <h2 className="text-sm font-bold text-[#1E3A8A]">Pengaturan Kebijakan Koperasi &amp; Kop Surat Resmi</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Simpanan Pokok 1x (Rp)</label>
              <input
                type="number"
                className="input-editable font-ledger tabular-nums"
                value={policyForm.simpanan_pokok}
                onChange={(e) => setPolicyForm({ ...policyForm, simpanan_pokok: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Simpanan Wajib Bulanan (Rp)</label>
              <input
                type="number"
                className="input-editable font-ledger tabular-nums"
                value={policyForm.simpanan_wajib}
                onChange={(e) => setPolicyForm({ ...policyForm, simpanan_wajib: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Plafon Maksimal Pinjaman (% Total Simpanan / Kelipatan)
              </label>
              <input
                type="number"
                min={200}
                max={500}
                step={10}
                className="input-editable font-ledger tabular-nums"
                value={policyForm.plafon_persen}
                onChange={(e) => setPolicyForm({ ...policyForm, plafon_persen: Number(e.target.value) })}
              />
              <p className="mt-1 text-[11px] text-[#475569]">
                Aktif: <strong className="text-[#1E3A8A]">{formatPlafonLabel(policyForm.plafon_persen)} total simpanan</strong> (rentang Kopkar: 200% - 500% / 2x - 5x).
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Batas Angsuran (% Gaji Bersih / THP)</label>
              <input
                type="number"
                min={1}
                max={50}
                className="input-editable font-ledger tabular-nums"
                value={policyForm.rasio_gaji_maks_persen}
                onChange={(e) => setPolicyForm({ ...policyForm, rasio_gaji_maks_persen: Number(e.target.value) })}
              />
              <p className="mt-1 text-[11px] text-[#475569]">
                Standar Kopkar: 30% - 35% dari gaji bersih (Take Home Pay) via potong gaji otomatis.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Bunga / Jasa Default (% / Bulan)</label>
              <input
                type="number"
                step={0.1}
                className="input-editable font-ledger tabular-nums"
                value={policyForm.bunga_default_persen}
                onChange={(e) => setPolicyForm({ ...policyForm, bunga_default_persen: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Nama Koperasi (Kop Surat)</label>
              <input
                type="text"
                className="input-editable"
                value={policyForm.kop_surat.nama_koperasi}
                onChange={(e) =>
                  setPolicyForm({ ...policyForm, kop_surat: { ...policyForm.kop_surat, nama_koperasi: e.target.value } })
                }
              />
            </div>
          </div>
          <div className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 text-xs text-[#1E3A8A] space-y-1">
            <div className="font-bold">Ketentuan Pengaman Pinjaman Koperasi Karyawan (Kopkar)</div>
            <ul className="list-disc pl-4 space-y-0.5 text-[#334155]">
              <li>
                Plafon pinjaman berbasis kelipatan total simpanan (<strong>2x - 5x / 200% - 500%</strong>) dengan tetap memvalidasi kecukupan Saldo Kas Koperasi.
              </li>
              <li>
                Pengaman utama berupa <strong>potong gaji otomatis (SI Penggajian)</strong> dengan total angsuran maksimal <strong>{policyForm.rasio_gaji_maks_persen}%</strong> dari gaji bersih (Take Home Pay).
              </li>
              <li>
                <strong>Klausul Resign / Berhenti Kerja:</strong> Apabila karyawan resign sebelum pinjaman lunas, sisa pinjaman dipotong langsung dari saldo simpanan anggota ditambah pemotongan uang pesangon/gaji terakhir melalui HRD.
              </li>
            </ul>
          </div>

          <button
            type="submit"
            className="min-h-[42px] rounded-md bg-[#1E3A8A] px-6 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] transition"
          >
            Simpan Kebijakan
          </button>
        </form>
      )}

      {/* Tab 4: SI Personalia & Penggajian Master Data */}
      {tab === 'pegawai' && (
        <div className="space-y-6">
          {user.role === 'Pimpinan' && (
            <form onSubmit={handleCreatePegawai} className="ledger-card p-6 space-y-4">
              <h2 className="text-sm font-bold text-[#1E3A8A]">
                Tambah Pegawai Real Baru ke SI Personalia &amp; SI Penggajian
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-[#334155] mb-1">NIP Pegawai *</label>
                  <input
                    type="text"
                    className="input-editable font-ledger"
                    placeholder="mis. 20010510015"
                    value={newPegawai.nip}
                    onChange={(e) => setNewPegawai({ ...newPegawai, nip: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="Nama pegawai"
                    value={newPegawai.nama}
                    onChange={(e) => setNewPegawai({ ...newPegawai, nama: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Departemen *</label>
                  <select
                    className="input-editable"
                    value={newPegawai.kode_dept}
                    onChange={(e) => setNewPegawai({ ...newPegawai, kode_dept: e.target.value })}
                  >
                    {depts.map((d) => (
                      <option key={d.kode_dept} value={d.kode_dept}>
                        {d.nama_dept}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Jabatan *</label>
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="mis. Staff Keuangan"
                    value={newPegawai.jabatan}
                    onChange={(e) => setNewPegawai({ ...newPegawai, jabatan: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Tempat &amp; Tgl Lahir</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      className="input-editable"
                      value={newPegawai.tempat_lahir}
                      onChange={(e) => setNewPegawai({ ...newPegawai, tempat_lahir: e.target.value })}
                    />
                    <input
                      type="date"
                      className="input-editable font-ledger"
                      value={newPegawai.tgl_lahir}
                      onChange={(e) => setNewPegawai({ ...newPegawai, tgl_lahir: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Jenis Kelamin</label>
                  <select
                    className="input-editable"
                    value={newPegawai.jenis_kelamin}
                    onChange={(e) => setNewPegawai({ ...newPegawai, jenis_kelamin: e.target.value })}
                  >
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Gaji Bersih (Rp) *</label>
                  <input
                    type="number"
                    min={0}
                    className="input-editable font-ledger tabular-nums"
                    value={newPegawai.gaji_bersih}
                    onChange={(e) => setNewPegawai({ ...newPegawai, gaji_bersih: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">Potongan Berjalan (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    className="input-editable font-ledger tabular-nums"
                    value={newPegawai.potongan_berjalan}
                    onChange={(e) => setNewPegawai({ ...newPegawai, potongan_berjalan: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#334155] mb-1">No. HP &amp; Email</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      className="input-editable font-ledger"
                      placeholder="08..."
                      value={newPegawai.no_telp}
                      onChange={(e) => setNewPegawai({ ...newPegawai, no_telp: e.target.value })}
                    />
                    <input
                      type="email"
                      className="input-editable"
                      placeholder="email@ptabc.co.id"
                      value={newPegawai.email}
                      onChange={(e) => setNewPegawai({ ...newPegawai, email: e.target.value })}
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[#334155] mb-1">Alamat Lengkap</label>
                  <input
                    type="text"
                    className="input-editable"
                    placeholder="Alamat domisili pegawai"
                    value={newPegawai.alamat}
                    onChange={(e) => setNewPegawai({ ...newPegawai, alamat: e.target.value })}
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full min-h-[42px] rounded-md bg-[#1E3A8A] py-2 px-4 text-xs font-semibold text-white hover:bg-[#1E40AF] transition"
                  >
                    + Simpan ke SI Personalia
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="ledger-card p-6 space-y-3">
            <h2 className="text-sm font-bold text-[#1E3A8A]">
              Basis Data Induk Karyawan (SI Personalia &amp; SI Penggajian PT ABC)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBD5E1] bg-[#EFF4FA] text-left font-semibold text-[#334155]">
                    <th className="px-3 py-2.5">NIP</th>
                    <th className="px-3 py-2.5">Nama Pegawai</th>
                    <th className="px-3 py-2.5">Departemen / Jabatan</th>
                    <th className="px-3 py-2.5 text-right">Gaji Bersih</th>
                    <th className="px-3 py-2.5 text-right">Potongan Berjalan</th>
                    <th className="px-3 py-2.5 text-center">No. Anggota</th>
                    <th className="px-3 py-2.5 text-center">Status Pegawai</th>
                    {user.role === 'Pimpinan' && <th className="px-3 py-2.5 text-center">Simulasi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE6F2]">
                  {pegawaiList.map((p) => (
                    <tr key={p.nip} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2 font-semibold font-ledger text-[#0F172A]">{p.nip}</td>
                      <td className="px-3 py-2 font-medium text-[#0F172A]">{p.nama}</td>
                      <td className="px-3 py-2 text-[#334155]">{p.nama_dept} / {p.jabatan}</td>
                      <td className="px-3 py-2 text-right font-ledger tabular-nums text-[#0F172A]">{formatRp(p.gaji_bersih)}</td>
                      <td className="px-3 py-2 text-right font-ledger tabular-nums text-[#0F172A]">{formatRp(p.potongan_berjalan)}</td>
                      <td className="px-3 py-2 text-center font-ledger text-[#334155]">{p.no_anggota || '-'}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`ledger-stamp ${
                          p.status_pegawai === 'Aktif'
                            ? 'bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]'
                            : 'bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]'
                        }`}>
                          {p.status_pegawai}
                        </span>
                      </td>
                      {user.role === 'Pimpinan' && (
                        <td className="px-3 py-2 text-center space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => handleTogglePegawaiStatus(p)}
                            className="font-semibold text-[#1E3A8A] hover:underline"
                          >
                            Ubah Status
                          </button>
                          <button
                            onClick={() => {
                              setEditingPegawai(p);
                              setEditGaji(String(p.gaji_bersih));
                              setEditPotongan(String(p.potongan_berjalan));
                              setEditStatusPegawai(p.status_pegawai);
                            }}
                            className="font-semibold text-[#0369A1] hover:underline"
                          >
                            Edit Gaji
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {pegawaiList.length === 0 && (
                    <tr>
                      <td colSpan={user.role === 'Pimpinan' ? 8 : 7} className="px-3 py-6 text-center text-[#475569]">
                        Belum ada data induk pegawai dari SI Personalia.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit Akun User */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-user-title"
        >
          <form onSubmit={handleSaveUserEdit} className="w-full max-w-md rounded-xl border border-[#CBD5E1] bg-white p-6 shadow-xl space-y-4">
            <h3 id="modal-edit-user-title" className="text-base font-bold text-[#1E3A8A]">
              Edit Akun Pengguna ({editingUser.username})
            </h3>
            {editingUser.id_user !== user.id_user && editingUser.role !== 'Anggota' && (
              <div>
                <label className="block text-xs font-medium text-[#334155] mb-1">Role</label>
                <select
                  className="input-editable"
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                >
                  <option value="Petugas">Petugas</option>
                  <option value="Pimpinan">Pimpinan</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Reset Password Baru (opsional, min. 6 karakter)</label>
              <input
                type="password"
                className="input-editable"
                placeholder="Kosongkan jika tidak mengubah password"
                value={editUserPassword}
                onChange={(e) => setEditUserPassword(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="min-h-[38px] rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
              >
                Batal
              </button>
              <button type="submit" className="min-h-[38px] rounded-md bg-[#1E3A8A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]">
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Gaji & Status Pegawai SI Penggajian */}
      {editingPegawai && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-pegawai-title"
        >
          <form onSubmit={handleSavePegawaiEdit} className="w-full max-w-md rounded-xl border border-[#CBD5E1] bg-white p-6 shadow-xl space-y-4">
            <h3 id="modal-edit-pegawai-title" className="text-base font-bold text-[#1E3A8A]">
              Perbarui SI Penggajian ({editingPegawai.nama})
            </h3>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Gaji Bersih (Rp)</label>
              <input
                type="number"
                min={0}
                className="input-editable font-ledger tabular-nums"
                value={editGaji}
                onChange={(e) => setEditGaji(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Potongan Berjalan (Rp)</label>
              <input
                type="number"
                min={0}
                className="input-editable font-ledger tabular-nums"
                value={editPotongan}
                onChange={(e) => setEditPotongan(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Status Kepegawaian</label>
              <select
                className="input-editable"
                value={editStatusPegawai}
                onChange={(e) => setEditStatusPegawai(e.target.value as 'Aktif' | 'Non-Aktif')}
              >
                <option value="Aktif">Aktif</option>
                <option value="Non-Aktif">Non-Aktif</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPegawai(null)}
                className="min-h-[38px] rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#EFF4FA]"
              >
                Batal
              </button>
              <button type="submit" className="min-h-[38px] rounded-md bg-[#1E3A8A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]">
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
