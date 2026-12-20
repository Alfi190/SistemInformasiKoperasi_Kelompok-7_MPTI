import React, { useEffect, useState } from 'react';
import { apiFetch, setAuthSession } from '../lib/api';
import { showFeedbackPopup } from '../components/FeedbackPopupHost';
import type { AuthUser, PolicyConfig, UserRole } from '../types';

interface HakAksesLogPageProps {
  user: AuthUser;
  policy: PolicyConfig;
  onPolicyUpdated: (next: PolicyConfig) => void;
}

export const HakAksesLogPage: React.FC<HakAksesLogPageProps> = ({ user, policy, onPolicyUpdated }) => {
  const [users, setUsers] = useState<Array<Record<string, unknown>>>([]);
  const [draft, setDraft] = useState<PolicyConfig>(policy);
  const [dirtyPolicy, setDirtyPolicy] = useState(false);
  const [newNama, setNewNama] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('Pengurus');

  const load = () => {
    apiFetch<{ users: Array<Record<string, unknown>> }>('/api/users')
      .then((res) => setUsers(res.users))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!dirtyPolicy) setDraft(policy);
  }, [policy, dirtyPolicy]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string; policy: PolicyConfig }>('/api/policy', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      onPolicyUpdated(res.policy);
      setDirtyPolicy(false);
      showFeedbackPopup('ok', res.message);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleResetPassword = async (idUser: number, username: string) => {
    const next = window.prompt(`Masukkan password baru untuk akun '${username}' (min. 6 karakter):`);
    if (next === null || !next.trim()) return;
    try {
      const res = await apiFetch<{ message: string; token?: string }>(`/api/users/${idUser}`, {
        method: 'PATCH',
        body: JSON.stringify({ reset_password: next.trim() }),
      });
      if (res.token && idUser === user.id_user) {
        setAuthSession(res.token, user);
      }
      showFeedbackPopup('ok', res.message);
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleChangeRole = async (idUser: number, role: UserRole) => {
    try {
      const res = await apiFetch<{ message: string }>(`/api/users/${idUser}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ message: string }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({ nama: newNama, username: newUsername, password: newPassword, role: newRole }),
      });
      showFeedbackPopup('ok', res.message);
      setNewNama(''); setNewUsername(''); setNewPassword('');
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  const handleToggleUser = async (idUser: number, current: string) => {
    try {
      const next = current === 'Aktif' ? 'Nonaktif' : 'Aktif';
      const res = await apiFetch<{ message: string }>(`/api/users/${idUser}`, {
        method: 'PATCH',
        body: JSON.stringify({ status_user: next }),
      });
      showFeedbackPopup('ok', res.message);
      load();
    } catch (err) {
      showFeedbackPopup('err', (err as Error).message);
    }
  };

  if (user.role !== 'Manajer') {
    return (
      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 text-sm text-[#991B1B]">
        Akses pengaturan akun &amp; kebijakan hanya untuk peran <strong>Manajer</strong>.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg bg-[#1E3A8A] border-b-2 border-[#60A5FA] px-6 py-4 text-white">
        <h1 className="text-base sm:text-lg font-bold">Pengaturan Akun &amp; Kebijakan Koperasi</h1>
      </div>

      <form onSubmit={handleSavePolicy} className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4 text-xs">
        <h2 className="text-sm font-bold text-[#1E3A8A]">Kebijakan Koperasi &amp; Kop Surat Resmi</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="font-semibold block mb-1">Simpanan Pokok (Rp)</label>
            <input type="number" className="input-editable font-ledger" value={draft.simpanan_pokok} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, simpanan_pokok: Number(e.target.value) }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Simpanan Wajib (Rp)</label>
            <input type="number" className="input-editable font-ledger" value={draft.simpanan_wajib} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, simpanan_wajib: Number(e.target.value) }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Plafon Maks. (% Saldo Simpanan)</label>
            <input type="number" className="input-editable font-ledger" value={draft.plafon_persen} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, plafon_persen: Number(e.target.value) }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Batas Angsuran (% Gaji Bersih)</label>
            <input type="number" className="input-editable font-ledger" value={draft.rasio_gaji_maks_persen} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, rasio_gaji_maks_persen: Number(e.target.value) }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Jasa / Bunga Default (% / bln)</label>
            <input type="number" step="0.1" className="input-editable font-ledger" value={draft.bunga_default_persen} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, bunga_default_persen: Number(e.target.value) }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Metode Perhitungan Jasa</label>
            <select className="input-editable" value={draft.metode_perhitungan_default || 'Flat'} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, metode_perhitungan_default: e.target.value as 'Flat' | 'Tanpa Jasa' }); }}>
              <option value="Flat">Flat</option>
              <option value="Tanpa Jasa">Tanpa Jasa</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="font-semibold block mb-1">Nama Koperasi (Kop Surat)</label>
            <input className="input-editable" value={draft.kop_surat.nama_koperasi} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, nama_koperasi: e.target.value } }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Kota</label>
            <input className="input-editable" value={draft.kop_surat.kota} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, kota: e.target.value } }); }} />
          </div>
          <div className="sm:col-span-2">
            <label className="font-semibold block mb-1">Alamat Kop Surat</label>
            <input className="input-editable" value={draft.kop_surat.alamat} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, alamat: e.target.value } }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Badan Hukum</label>
            <input className="input-editable" value={draft.kop_surat.badan_hukum} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, badan_hukum: e.target.value } }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Telepon</label>
            <input className="input-editable" value={draft.kop_surat.telepon} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, telepon: e.target.value } }); }} />
          </div>
          <div>
            <label className="font-semibold block mb-1">Email</label>
            <input className="input-editable" value={draft.kop_surat.email} onChange={(e) => { setDirtyPolicy(true); setDraft({ ...draft, kop_surat: { ...draft.kop_surat, email: e.target.value } }); }} />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" className="rounded-md bg-[#1E3A8A] px-5 py-2 font-semibold text-white hover:bg-[#1E40AF]">
            Simpan Kebijakan
          </button>
        </div>
      </form>

      <div className="rounded-lg border border-[#CBD5E1] bg-white p-6 space-y-4 text-xs">
        <h2 className="text-sm font-bold text-[#1E3A8A]">Manajemen Akun Pengguna (3 Role: Pengurus, Manajer, Anggota)</h2>
        <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input className="input-editable" placeholder="Nama Lengkap *" value={newNama} onChange={(e) => setNewNama(e.target.value)} required />
          <input className="input-editable" placeholder="Username *" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} required />
          <input type="password" className="input-editable" placeholder="Password (min 6) *" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={6} />
          <select className="input-editable" value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)}>
            <option value="Pengurus">Pengurus</option>
            <option value="Manajer">Manajer</option>
          </select>
          <button type="submit" className="rounded-md bg-[#0369A1] px-4 py-2 font-semibold text-white hover:bg-[#075985]">Tambah Akun</button>
        </form>

        <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#EFF4FA] border-b border-[#CBD5E1] text-left">
                <th className="px-3 py-2.5">Username</th>
                <th className="px-3 py-2.5">Nama</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5 text-center">Status</th>
                <th className="px-3 py-2.5 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF4FA]">
              {users.map((u) => (
                <tr key={String(u.id_user)}>
                  <td className="px-3 py-2 font-ledger font-semibold">{String(u.username)}</td>
                  <td className="px-3 py-2">{String(u.nama)}</td>
                  <td className="px-3 py-2">
                    {Number(u.id_user) !== user.id_user && !u.id_anggota ? (
                      <select
                        className="input-editable py-1 text-xs w-28 font-semibold text-[#1E3A8A]"
                        value={String(u.role)}
                        onChange={(e) => handleChangeRole(Number(u.id_user), e.target.value as UserRole)}
                      >
                        <option value="Pengurus">Pengurus</option>
                        <option value="Manajer">Manajer</option>
                      </select>
                    ) : (
                      <span className="font-semibold text-[#1E3A8A]">{String(u.role)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">{String(u.status_user)}</td>
                  <td className="px-3 py-2 text-center whitespace-nowrap space-x-1.5">
                    {Number(u.id_user) !== user.id_user && (
                      <button onClick={() => handleToggleUser(Number(u.id_user), String(u.status_user))} className="rounded border border-[#CBD5E1] px-2.5 py-1 font-semibold hover:bg-[#EFF4FA]">
                        {u.status_user === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                    <button onClick={() => handleResetPassword(Number(u.id_user), String(u.username))} className="rounded border border-[#CBD5E1] px-2.5 py-1 font-semibold hover:bg-[#EFF4FA]">
                      Reset Password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
