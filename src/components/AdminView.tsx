import React, { useEffect, useState } from 'react';
import {
  Building2,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import { formatRupiah, resolveEffectivePermissions } from '../utils/financeRules';
import { SignatureLayoutEditor } from './SignatureLayoutEditor';
import {
  MONTHS_ID,
  PERMISSION_LABELS,
  ROLE_LABELS,
  type AcademicYear,
  type ActivityLog,
  type BillRecord,
  type Major,
  type PermissionKey,
  type PpdbOrder,
  type SchoolClass,
  type SchoolProfile,
  type Student,
  type UserAccount,
  type UserRole,
} from '../types/finance';

interface AdminViewProps {
  currentUser: UserAccount;
  academicYears: AcademicYear[];
  majors: Major[];
  classes: SchoolClass[];
  onRefreshMeta: () => Promise<void>;
}

const ALL_PERMISSIONS: PermissionKey[] = [
  'module_ppdb',
  'module_spp_campus_1',
  'module_spp_campus_2',
  'module_pengembangan',
  'module_import',
  'module_reports',
  'module_master_data',
  'module_user_rbac',
];

export const AdminView: React.FC<AdminViewProps> = ({
  currentUser,
  academicYears,
  majors,
  classes,
  onRefreshMeta,
}) => {
  const isSuperAdmin = currentUser.role === 'super_admin';
  const [activeTab, setActiveTab] = useState<'users' | 'master' | 'bills' | 'school' | 'logs'>('users');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [adminBills, setAdminBills] = useState<BillRecord[]>([]);
  const [adminPpdbOrders, setAdminPpdbOrders] = useState<PpdbOrder[]>([]);
  const [billsLoading, setBillsLoading] = useState(false);
  const [school, setSchool] = useState<SchoolProfile | null>(null);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [schemaSql, setSchemaSql] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Admin Bills Filters & Edit/Delete Modals
  const [billSearch, setBillSearch] = useState('');
  const [billFilterType, setBillFilterType] = useState<'all' | 'spp' | 'pengembangan' | 'ppdb'>('all');
  const [billFilterCampus, setBillFilterCampus] = useState('');
  const [billFilterStatus, setBillFilterStatus] = useState('');
  const [confirmDeleteBillId, setConfirmDeleteBillId] = useState<number | null>(null);
  const [confirmDeletePpdbId, setConfirmDeletePpdbId] = useState<number | null>(null);

  const [editBillTarget, setEditBillTarget] = useState<BillRecord | null>(null);
  const [editBillTitle, setEditBillTitle] = useState('');
  const [editBillAmount, setEditBillAmount] = useState(0);
  const [editBillMonth, setEditBillMonth] = useState<number>(10);
  const [editBillYear, setEditBillYear] = useState<number>(2026);
  const [editBillDueDate, setEditBillDueDate] = useState('');
  const [editBillSaving, setEditBillSaving] = useState(false);
  const [editBillError, setEditBillError] = useState('');

  const [editPpdbTarget, setEditPpdbTarget] = useState<PpdbOrder | null>(null);
  const [editPpdbScholarshipName, setEditPpdbScholarshipName] = useState('');
  const [editPpdbScholarshipAmount, setEditPpdbScholarshipAmount] = useState(0);
  const [editPpdbNotes, setEditPpdbNotes] = useState('');
  const [editPpdbSaving, setEditPpdbSaving] = useState(false);
  const [editPpdbError, setEditPpdbError] = useState('');

  // Create User Modal
  const [showUserForm, setShowUserForm] = useState(false);
  const [uUsername, setUUsername] = useState('');
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState<UserRole>('bendahara_pengembangan');
  const [uNip, setUNip] = useState('');

  // Reset Password Modal
  const [resetTargetUser, setResetTargetUser] = useState<UserAccount | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState('');

  // Edit User Modal
  const [editTargetUser, setEditTargetUser] = useState<UserAccount | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('bendahara_ppdb');
  const [editNip, setEditNip] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  // Create Student Form
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [sNisn, setSNisn] = useState('');
  const [sNis, setSNis] = useState('');
  const [sName, setSName] = useState('');
  const [sGender, setSGender] = useState<'L' | 'P'>('L');
  const [sCampus, setSCampus] = useState<1 | 2>(1);
  const [sClassId, setSClassId] = useState<number>(classes[0]?.id || 0);
  const [sMajorId, setSMajorId] = useState<number>(majors[0]?.id || 0);

  // Edit Student Modal
  const [editStudentTarget, setEditStudentTarget] = useState<Student | null>(null);
  const [esNisn, setEsNisn] = useState('');
  const [esNis, setEsNis] = useState('');
  const [esName, setEsName] = useState('');
  const [esGender, setEsGender] = useState<'L' | 'P'>('L');
  const [esCampus, setEsCampus] = useState<1 | 2>(1);
  const [esClassId, setEsClassId] = useState<number>(0);
  const [esMajorId, setEsMajorId] = useState<number>(0);
  const [esParentName, setEsParentName] = useState('');
  const [esParentPhone, setEsParentPhone] = useState('');
  const [esIsPpdbNew, setEsIsPpdbNew] = useState(false);
  const [esStatus, setEsStatus] = useState<'aktif' | 'lulus' | 'pindah'>('aktif');
  const [editStudentSaving, setEditStudentSaving] = useState(false);
  const [editStudentError, setEditStudentError] = useState('');

  // Quick Master Forms
  const [newMajorCode, setNewMajorCode] = useState('');
  const [newMajorName, setNewMajorName] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [newClassCampus, setNewClassCampus] = useState<1 | 2>(1);
  const [newClassMajor, setNewClassMajor] = useState<number>(majors[0]?.id || 0);

  // Edit / Delete Class & Major State
  const [editClassTarget, setEditClassTarget] = useState<SchoolClass | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassGrade, setEditClassGrade] = useState('X');
  const [editClassMajorId, setEditClassMajorId] = useState<number>(0);
  const [editClassCampus, setEditClassCampus] = useState<1 | 2>(1);
  const [editClassSaving, setEditClassSaving] = useState(false);
  const [editClassError, setEditClassError] = useState('');
  const [confirmDeleteClassId, setConfirmDeleteClassId] = useState<number | null>(null);

  const [editMajorTarget, setEditMajorTarget] = useState<Major | null>(null);
  const [editMajorCode, setEditMajorCode] = useState('');
  const [editMajorName, setEditMajorName] = useState('');
  const [editMajorSaving, setEditMajorSaving] = useState(false);
  const [editMajorError, setEditMajorError] = useState('');
  const [confirmDeleteMajorId, setConfirmDeleteMajorId] = useState<number | null>(null);

  async function loadUsers() {
    const res = await apiRequest<{ users: UserAccount[] }>('/api/admin/users');
    setUsers(res.users);
  }

  async function loadStudents() {
    const res = await apiRequest<{ students: Student[] }>('/api/admin/students');
    setStudents(res.students);
  }

  async function loadAdminBills() {
    if (!isSuperAdmin) return;
    setBillsLoading(true);
    try {
      const params = new URLSearchParams();
      if (billFilterType === 'spp' || billFilterType === 'pengembangan') {
        params.set('billType', billFilterType);
      }
      if (billFilterCampus) params.set('campus', billFilterCampus);
      if (billFilterStatus) params.set('status', billFilterStatus);
      if (billSearch.trim()) params.set('q', billSearch.trim());

      const res = await apiRequest<{ bills: BillRecord[]; ppdbOrders: PpdbOrder[] }>(
        `/api/admin/bills?${params.toString()}`
      );
      setAdminBills(res.bills);
      setAdminPpdbOrders(res.ppdbOrders);
    } finally {
      setBillsLoading(false);
    }
  }

  async function loadSchool() {
    const res = await apiRequest<{ profile: SchoolProfile }>('/api/admin/school-profile');
    setSchool(res.profile);
  }

  async function loadLogsAndSchema() {
    const [lRes, sRes] = await Promise.all([
      apiRequest<{ logs: ActivityLog[] }>('/api/admin/logs'),
      apiRequest<{ sql: string }>('/api/admin/schema'),
    ]);
    setLogs(lRes.logs);
    setSchemaSql(sRes.sql);
  }

  useEffect(() => {
    setError('');
    if (activeTab === 'users') loadUsers().catch((e) => setError(e.message));
    if (activeTab === 'master') loadStudents().catch((e) => setError(e.message));
    if (activeTab === 'bills' && isSuperAdmin) loadAdminBills().catch((e) => setError(e.message));
    if (activeTab === 'school') loadSchool().catch((e) => setError(e.message));
    if (activeTab === 'logs') loadLogsAndSchema().catch((e) => setError(e.message));
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'bills' && isSuperAdmin) {
      loadAdminBills().catch((e) => setError(e.message));
    }
  }, [billFilterType, billFilterCampus, billFilterStatus, billSearch]);

  async function handleTogglePermission(targetUser: UserAccount, perm: PermissionKey) {
    const current = new Set(targetUser.customPermissions);
    if (current.has(perm)) {
      current.delete(perm);
    } else {
      current.add(perm);
    }
    const nextCustom = Array.from(current);
    const previousUsers = users;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === targetUser.id
          ? {
              ...u,
              customPermissions: nextCustom,
              effectivePermissions: resolveEffectivePermissions(u.role, nextCustom),
            }
          : u
      )
    );
    try {
      const res = await apiRequest<{ ok: boolean; user?: UserAccount }>(
        `/api/admin/users/${targetUser.id}/permissions`,
        {
          method: 'PUT',
          body: JSON.stringify({ permissions: nextCustom }),
        }
      );
      if (res.user) {
        setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.user! : u)));
      }
      setNotice(`Hak akses dinamis untuk ${targetUser.name} diperbarui.`);
    } catch (err) {
      setUsers(previousUsers);
      setError(err instanceof Error ? err.message : 'Gagal mengubah hak akses.');
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: uUsername,
          name: uName,
          email: uEmail,
          password: uPassword,
          role: uRole,
          nipNiy: uNip || '-',
        }),
      });
      setShowUserForm(false);
      setUUsername('');
      setUName('');
      setUEmail('');
      setUPassword('');
      setUNip('');
      setNotice('Akun pengguna baru berhasil dibuat.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun.');
    }
  }

  async function handleDeleteUser(id: number) {
    try {
      await apiRequest(`/api/admin/users/${id}`, { method: 'DELETE' });
      setNotice('Akun pengguna dihapus.');
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    }
  }

  function openResetModal(u: UserAccount) {
    setResetTargetUser(u);
    setResetPassword('');
    setResetConfirm('');
    setShowResetPass(false);
    setResetError('');
  }

  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTargetUser) return;
    setResetError('');
    if (resetPassword.length < 6) {
      setResetError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (resetPassword !== resetConfirm) {
      setResetError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setResetSaving(true);
    try {
      await apiRequest(`/api/admin/users/${resetTargetUser.id}/reset-password`, {
        method: 'PUT',
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      const targetName = resetTargetUser.name;
      const targetUsername = resetTargetUser.username;
      setResetTargetUser(null);
      setNotice(`Kata sandi untuk ${targetName} (@${targetUsername}) berhasil direset.`);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal mereset kata sandi.');
    } finally {
      setResetSaving(false);
    }
  }

  function openEditUserModal(u: UserAccount) {
    setEditTargetUser(u);
    setEditUsername(u.username);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditNip(u.nipNiy || '-');
    setEditActive(u.isActive !== false);
    setEditError('');
  }

  async function handleEditUserSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTargetUser) return;
    setEditError('');
    setEditSaving(true);
    try {
      await apiRequest(`/api/admin/users/${editTargetUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          username: editUsername,
          name: editName,
          email: editEmail,
          role: editRole,
          nipNiy: editNip,
          isActive: editActive,
        }),
      });
      setEditTargetUser(null);
      setNotice(`Data akun ${editName} berhasil diperbarui.`);
      await loadUsers();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    } finally {
      setEditSaving(false);
    }
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    const activeYear = academicYears.find((y) => y.isActive) || academicYears[0];
    try {
      await apiRequest('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          nisn: sNisn,
          nis: sNis,
          fullName: sName,
          gender: sGender,
          campus: sCampus,
          classId: sClassId || classes[0]?.id,
          majorId: sMajorId || majors[0]?.id,
          academicYearId: activeYear?.id,
          isPpdbNew: false,
        }),
      });
      setShowStudentForm(false);
      setSNisn('');
      setSNis('');
      setSName('');
      setNotice('Siswa baru berhasil ditambahkan.');
      await loadStudents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah siswa.');
    }
  }

  async function handleDeleteStudent(id: number) {
    try {
      await apiRequest(`/api/admin/students/${id}`, { method: 'DELETE' });
      setNotice('Data siswa dihapus.');
      await loadStudents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus siswa.');
    }
  }

  function openEditStudentModal(st: Student) {
    setEditStudentTarget(st);
    setEsNisn(st.nisn);
    setEsNis(st.nis);
    setEsName(st.fullName);
    setEsGender(st.gender);
    setEsCampus(st.campus);
    setEsClassId(st.classId);
    setEsMajorId(st.majorId);
    setEsParentName(st.parentName || '-');
    setEsParentPhone(st.parentPhone || '-');
    setEsIsPpdbNew(Boolean(st.isPpdbNew));
    setEsStatus(st.status || 'aktif');
    setEditStudentError('');
  }

  async function handleEditStudentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editStudentTarget) return;
    setEditStudentError('');
    setEditStudentSaving(true);
    try {
      await apiRequest(`/api/admin/students/${editStudentTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nisn: esNisn,
          nis: esNis,
          fullName: esName,
          gender: esGender,
          campus: esCampus,
          classId: esClassId,
          majorId: esMajorId,
          academicYearId: editStudentTarget.academicYearId,
          parentName: esParentName,
          parentPhone: esParentPhone,
          isPpdbNew: esIsPpdbNew,
          status: esStatus,
        }),
      });
      setEditStudentTarget(null);
      setNotice(`Data siswa ${esName} berhasil diperbarui.`);
      await loadStudents();
    } catch (err) {
      setEditStudentError(err instanceof Error ? err.message : 'Gagal memperbarui data siswa.');
    } finally {
      setEditStudentSaving(false);
    }
  }

  function openEditBillModal(b: BillRecord) {
    setEditBillTarget(b);
    setEditBillTitle(b.title);
    setEditBillAmount(b.amount);
    setEditBillMonth(b.billingMonth || 1);
    setEditBillYear(b.billingYear);
    setEditBillDueDate(b.dueDate);
    setEditBillError('');
    setConfirmDeleteBillId(null);
  }

  async function handleEditBillSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editBillTarget) return;
    setEditBillError('');
    setEditBillSaving(true);
    try {
      await apiRequest(`/api/admin/bills/${editBillTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          billType: editBillTarget.billType,
          title: editBillTitle,
          amount: editBillAmount,
          billingMonth: editBillTarget.billType === 'spp' ? editBillMonth : null,
          billingYear: editBillYear,
          dueDate: editBillDueDate,
        }),
      });
      setEditBillTarget(null);
      setNotice(`Tagihan "${editBillTitle}" berhasil diperbarui.`);
      await loadAdminBills();
    } catch (err) {
      setEditBillError(err instanceof Error ? err.message : 'Gagal memperbarui tagihan.');
    } finally {
      setEditBillSaving(false);
    }
  }

  async function handleDeleteAdminBill(b: BillRecord) {
    setError('');
    try {
      await apiRequest(`/api/admin/bills/${b.id}`, { method: 'DELETE' });
      setConfirmDeleteBillId(null);
      setNotice(`Tagihan "${b.title}" milik ${b.studentName} berhasil dihapus.`);
      await loadAdminBills();
    } catch (err) {
      setConfirmDeleteBillId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus tagihan.');
    }
  }

  function openEditPpdbModal(o: PpdbOrder) {
    setEditPpdbTarget(o);
    setEditPpdbScholarshipName(o.scholarshipName || '');
    setEditPpdbScholarshipAmount(o.scholarshipAmount || 0);
    setEditPpdbNotes(o.notes || '');
    setEditPpdbError('');
    setConfirmDeletePpdbId(null);
  }

  async function handleEditPpdbSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editPpdbTarget) return;
    setEditPpdbError('');
    setEditPpdbSaving(true);
    try {
      await apiRequest(`/api/admin/ppdb-orders/${editPpdbTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          scholarshipName: editPpdbScholarshipName,
          scholarshipAmount: editPpdbScholarshipAmount,
          notes: editPpdbNotes,
        }),
      });
      setEditPpdbTarget(null);
      setNotice(`Tagihan PPDB milik ${editPpdbTarget.studentName} berhasil diperbarui.`);
      await loadAdminBills();
    } catch (err) {
      setEditPpdbError(err instanceof Error ? err.message : 'Gagal memperbarui tagihan PPDB.');
    } finally {
      setEditPpdbSaving(false);
    }
  }

  async function handleDeleteAdminPpdb(o: PpdbOrder) {
    setError('');
    try {
      await apiRequest(`/api/admin/ppdb-orders/${o.id}`, { method: 'DELETE' });
      setConfirmDeletePpdbId(null);
      setNotice(`Tagihan PPDB milik ${o.studentName} berhasil dihapus.`);
      await loadAdminBills();
    } catch (err) {
      setConfirmDeletePpdbId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus tagihan PPDB.');
    }
  }

  async function handleAddMajor(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/majors', {
        method: 'POST',
        body: JSON.stringify({ code: newMajorCode, name: newMajorName }),
      });
      setNewMajorCode('');
      setNewMajorName('');
      setNotice('Jurusan ditambahkan.');
      await onRefreshMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah jurusan.');
    }
  }

  async function handleAddClass(e: React.FormEvent) {
    e.preventDefault();
    const activeYear = academicYears.find((y) => y.isActive) || academicYears[0];
    try {
      await apiRequest('/api/admin/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: newClassName,
          gradeLevel: newClassName.split(' ')[0] || 'X',
          majorId: newClassMajor || majors[0]?.id,
          campus: newClassCampus,
          academicYearId: activeYear?.id,
        }),
      });
      setNewClassName('');
      setNotice('Kelas baru ditambahkan.');
      await onRefreshMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah kelas.');
    }
  }

  function openEditClassModal(c: SchoolClass) {
    setEditClassTarget(c);
    setEditClassName(c.name);
    setEditClassGrade(c.gradeLevel || c.name.split(' ')[0] || 'X');
    setEditClassMajorId(c.majorId);
    setEditClassCampus(c.campus);
    setEditClassError('');
    setConfirmDeleteClassId(null);
  }

  async function handleEditClassSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editClassTarget) return;
    setEditClassError('');
    setEditClassSaving(true);
    try {
      await apiRequest(`/api/admin/classes/${editClassTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editClassName,
          gradeLevel: editClassGrade,
          majorId: editClassMajorId,
          campus: editClassCampus,
          academicYearId: editClassTarget.academicYearId,
        }),
      });
      setEditClassTarget(null);
      setNotice(`Data kelas ${editClassName} berhasil diperbarui.`);
      await Promise.all([onRefreshMeta(), loadStudents()]);
    } catch (err) {
      setEditClassError(err instanceof Error ? err.message : 'Gagal memperbarui kelas.');
    } finally {
      setEditClassSaving(false);
    }
  }

  async function handleDeleteClass(c: SchoolClass) {
    setError('');
    try {
      await apiRequest(`/api/admin/classes/${c.id}`, { method: 'DELETE' });
      setConfirmDeleteClassId(null);
      setNotice(`Kelas ${c.name} berhasil dihapus.`);
      await onRefreshMeta();
    } catch (err) {
      setConfirmDeleteClassId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus kelas.');
    }
  }

  function openEditMajorModal(m: Major) {
    setEditMajorTarget(m);
    setEditMajorCode(m.code);
    setEditMajorName(m.name);
    setEditMajorError('');
    setConfirmDeleteMajorId(null);
  }

  async function handleEditMajorSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editMajorTarget) return;
    setEditMajorError('');
    setEditMajorSaving(true);
    try {
      await apiRequest(`/api/admin/majors/${editMajorTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ code: editMajorCode, name: editMajorName }),
      });
      setEditMajorTarget(null);
      setNotice(`Jurusan ${editMajorCode.toUpperCase()} berhasil diperbarui.`);
      await Promise.all([onRefreshMeta(), loadStudents()]);
    } catch (err) {
      setEditMajorError(err instanceof Error ? err.message : 'Gagal memperbarui jurusan.');
    } finally {
      setEditMajorSaving(false);
    }
  }

  async function handleDeleteMajor(m: Major) {
    setError('');
    try {
      await apiRequest(`/api/admin/majors/${m.id}`, { method: 'DELETE' });
      setConfirmDeleteMajorId(null);
      setNotice(`Jurusan ${m.code} berhasil dihapus.`);
      await onRefreshMeta();
    } catch (err) {
      setConfirmDeleteMajorId(null);
      setError(err instanceof Error ? err.message : 'Gagal menghapus jurusan.');
    }
  }

  function handleFileToDataUri(
    file: File | undefined,
    field: 'logoData' | 'headmasterSignatureData' | 'treasurerSignatureData' | 'stampData'
  ) {
    if (!file || !school) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSchool({ ...school, [field]: reader.result });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveSchool(e: React.FormEvent) {
    e.preventDefault();
    if (!school) return;
    try {
      const res = await apiRequest<{ profile: SchoolProfile }>('/api/admin/school-profile', {
        method: 'PUT',
        body: JSON.stringify(school),
      });
      setSchool(res.profile);
      setNotice('Profil sekolah, Kop Surat, dan gambar TTD digital berhasil disimpan.');
      await onRefreshMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil sekolah.');
    }
  }

  const inputClass =
    'px-3 py-2 text-sm bg-white/[0.06] border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1]';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">
          Panel Super Admin: RBAC Dinamis, Master Data & Profil Sekolah
        </h2>
        <p className="text-sm text-slate-300 mt-0.5">
          Kelola akun bendahara, delegasikan hak akses Modul Pengembangan secara fleksibel, dan atur Kop Surat resmi.
        </p>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white/[0.05] border border-white/12 rounded-2xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'users' ? 'btn-gradient text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Shield className="w-3.5 h-3.5" />
          Akun & Delegasi Hak Akses
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('master')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'master' ? 'btn-gradient text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Master Siswa, Kelas & Jurusan
        </button>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('bills')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'bills' ? 'btn-gradient text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            Tagihan Siswa
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('school')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'school' ? 'btn-gradient text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          Kop Surat & TTD Digital
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
            activeTab === 'logs' ? 'btn-gradient text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          Log Aktivitas & Skema DB
        </button>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-500/15 border border-emerald-400/30 rounded-xl text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 bg-rose-500/15 border border-rose-400/30 rounded-xl text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* TAB 1: USERS & DYNAMIC PERMISSIONS */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <p className="text-sm text-slate-300">
              Centang kotak delegasi di bawah untuk memberikan atau mencabut akses modul secara dinamis (contoh: menugaskan{' '}
              <span className="font-semibold text-white">Modul Dana Pengembangan</span> atau{' '}
              <span className="font-semibold text-white">Laporan Terpadu</span> kepada Bendahara 1/2/3).
            </p>
            <button
              type="button"
              onClick={() => setShowUserForm((v) => !v)}
              className="btn-gradient px-3.5 py-2 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 inline mr-1 -mt-0.5" />
              Tambah Akun Staf
            </button>
          </div>

          {showUserForm && (
            <form
              onSubmit={handleCreateUser}
              className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  value={uUsername}
                  onChange={(e) => setUUsername(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  value={uName}
                  onChange={(e) => setUName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kata Sandi</label>
                <input
                  type="password"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Peran Utama</label>
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value as UserRole)}
                  className={`w-full ${inputClass}`}
                >
                  {Object.entries(ROLE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NIP / NIY</label>
                <input
                  type="text"
                  value={uNip}
                  onChange={(e) => setUNip(e.target.value)}
                  placeholder="NIY. ..."
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUserForm(false)}
                  className="px-4 py-2 text-sm bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl cursor-pointer"
                >
                  Simpan Akun
                </button>
              </div>
            </form>
          )}

          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Pengguna</th>
                    <th className="text-left font-semibold px-4 py-3">Peran Bawaan</th>
                    <th className="text-left font-semibold px-4 py-3">
                      Delegasi Hak Akses Dinamis (Modul Tambahan)
                    </th>
                    <th className="text-right font-semibold px-4 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {users.map((u) => (
                    <tr key={u.id} className="align-top hover:bg-white/[0.04] transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{u.name}</div>
                        <div className="text-xs text-slate-300">
                          @{u.username} · {u.email}
                        </div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">{u.nipNiy}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-white">{ROLE_LABELS[u.role]}</div>
                        {u.assignedCampus && (
                          <div className="text-slate-300 mt-0.5">
                            Terkunci di Kampus {u.assignedCampus}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {u.role === 'super_admin' ? (
                          <span className="text-xs text-blue-300">
                            Akses Penuh Seluruh Modul (Super Admin)
                          </span>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {ALL_PERMISSIONS.filter((p) => p !== 'module_user_rbac').map((perm) => {
                              const isDelegated = u.customPermissions.includes(perm);
                              const isEffective = u.effectivePermissions.includes(perm);
                              const isDefault = isEffective && !isDelegated;
                              return (
                                <label
                                  key={perm}
                                  className={`flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                                    perm === 'module_pengembangan'
                                      ? 'border-amber-400/35 bg-amber-500/10'
                                      : 'border-white/12 bg-white/[0.03]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isEffective}
                                    disabled={isDefault}
                                    onChange={() => handleTogglePermission(u, perm)}
                                    className="rounded border-white/30 accent-blue-500"
                                  />
                                  <span className={isDefault ? 'text-slate-400' : 'text-slate-100'}>
                                    {PERMISSION_LABELS[perm]}
                                    {isDefault ? ' (Bawaan)' : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Reset password ${u.name}`}
                            title="Reset Kata Sandi Pengguna"
                            onClick={() => openResetModal(u)}
                            className="p-1.5 text-amber-300 hover:bg-amber-500/15 rounded-lg cursor-pointer transition-colors"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit akun ${u.name}`}
                            title="Edit Data Akun"
                            onClick={() => openEditUserModal(u)}
                            className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {u.id !== currentUser.id && (
                            <button
                              type="button"
                              aria-label={`Hapus ${u.name}`}
                              title="Hapus Akun"
                              onClick={() => handleDeleteUser(u.id)}
                              className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MASTER DATA */}
      {activeTab === 'master' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 space-y-3">
              <form onSubmit={handleAddMajor} className="space-y-3">
                <h3 className="text-sm font-bold text-white">
                  Kelola Jurusan ({majors.length} Terdaftar)
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Kode (DKV)"
                    value={newMajorCode}
                    onChange={(e) => setNewMajorCode(e.target.value)}
                    required
                    className={`w-28 ${inputClass}`}
                  />
                  <input
                    type="text"
                    placeholder="Nama Jurusan Lengkap"
                    value={newMajorName}
                    onChange={(e) => setNewMajorName(e.target.value)}
                    required
                    className={`flex-1 ${inputClass}`}
                  />
                  <button
                    type="submit"
                    className="btn-gradient px-3.5 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>

              <div className="border-t border-white/10 pt-2.5 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {majors.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs"
                  >
                    <div className="min-w-0 flex-1 truncate">
                      <span className="font-mono font-semibold text-cyan-300 mr-2">{m.code}</span>
                      <span className="text-slate-100">{m.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Edit jurusan ${m.code}`}
                        title="Edit Jurusan"
                        onClick={() => openEditMajorModal(m)}
                        className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteMajorId === m.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteMajor(m)}
                            className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMajorId(null)}
                            className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Hapus jurusan ${m.code}`}
                          title="Hapus Jurusan"
                          onClick={() => setConfirmDeleteMajorId(m.id)}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 space-y-3">
              <form onSubmit={handleAddClass} className="space-y-3">
                <h3 className="text-sm font-bold text-white">
                  Kelola Kelas ({classes.length} Terdaftar)
                </h3>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Nama Kelas (X DKV 1)"
                    value={newClassName}
                    onChange={(e) => setNewClassName(e.target.value)}
                    required
                    className={`flex-1 min-w-[140px] ${inputClass}`}
                  />
                  <select
                    value={newClassMajor || majors[0]?.id || ''}
                    onChange={(e) => setNewClassMajor(Number(e.target.value))}
                    className={inputClass}
                  >
                    {majors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newClassCampus}
                    onChange={(e) => setNewClassCampus(Number(e.target.value) as 1 | 2)}
                    className={inputClass}
                  >
                    <option value={1}>Kampus 1</option>
                    <option value={2}>Kampus 2</option>
                  </select>
                  <button
                    type="submit"
                    className="btn-gradient px-3.5 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
                  >
                    Simpan
                  </button>
                </div>
              </form>

              <div className="border-t border-white/10 pt-2.5 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {classes.map((c) => {
                  const majorCode = majors.find((m) => m.id === c.majorId)?.code || c.majorCode || '-';
                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2 truncate">
                        <span className="font-semibold text-white">{c.name}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-cyan-300">{majorCode}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-300">Kampus {c.campus}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit kelas ${c.name}`}
                          title="Edit Data Kelas"
                          onClick={() => openEditClassModal(c)}
                          className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteClassId === c.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteClass(c)}
                              className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteClassId(null)}
                              className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Hapus kelas ${c.name}`}
                            title="Hapus Kelas"
                            onClick={() => setConfirmDeleteClassId(c.id)}
                            className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h3 className="text-base font-bold text-white">
              Master Data Siswa ({students.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadAuthorizedFile('/api/admin/students/export', 'Data_Siswa_Saat_Ini.xlsx')
                }
                className="px-3.5 py-2 text-sm font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-200 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" />
                Download Data Siswa (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => setShowStudentForm((v) => !v)}
                className="btn-gradient px-3.5 py-2 text-sm font-medium rounded-xl whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 inline mr-1 -mt-0.5" />
                Tambah Siswa
              </button>
            </div>
          </div>

          {showStudentForm && (
            <form
              onSubmit={handleCreateStudent}
              className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NISN</label>
                <input
                  type="text"
                  value={sNisn}
                  onChange={(e) => setSNisn(e.target.value)}
                  required
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NIS</label>
                <input
                  type="text"
                  value={sNis}
                  onChange={(e) => setSNis(e.target.value)}
                  className={`w-full ${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Jenis Kelamin</label>
                <select
                  value={sGender}
                  onChange={(e) => setSGender(e.target.value as 'L' | 'P')}
                  className={`w-full ${inputClass}`}
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kampus</label>
                <select
                  value={sCampus}
                  onChange={(e) => setSCampus(Number(e.target.value) as 1 | 2)}
                  className={`w-full ${inputClass}`}
                >
                  <option value={1}>Kampus 1</option>
                  <option value={2}>Kampus 2</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kelas</label>
                <select
                  value={sClassId || classes[0]?.id || ''}
                  onChange={(e) => {
                    const cId = Number(e.target.value);
                    setSClassId(cId);
                    const found = classes.find((c) => c.id === cId);
                    if (found) {
                      setSMajorId(found.majorId);
                      setSCampus(found.campus);
                    }
                  }}
                  className={`w-full ${inputClass}`}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Kampus {c.campus})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowStudentForm(false)}
                  className="px-4 py-2 text-sm bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn-gradient px-4 py-2 text-sm font-medium rounded-xl cursor-pointer"
                >
                  Simpan Siswa
                </button>
              </div>
            </form>
          )}

          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">NISN / NIS</th>
                    <th className="text-left font-semibold px-4 py-3">Nama Siswa</th>
                    <th className="text-left font-semibold px-4 py-3">Kampus</th>
                    <th className="text-left font-semibold px-4 py-3">Kelas</th>
                    <th className="text-left font-semibold px-4 py-3">Jurusan</th>
                    <th className="text-right font-semibold px-4 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {students.map((st) => (
                    <tr key={st.id} className="hover:bg-white/[0.04] transition-colors">
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-300">
                        {st.nisn} / {st.nis}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-white">{st.fullName}</td>
                      <td className="px-4 py-2.5 text-slate-200">Kampus {st.campus}</td>
                      <td className="px-4 py-2.5 text-slate-200">{st.className}</td>
                      <td className="px-4 py-2.5 text-slate-300">{st.majorName}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Edit siswa ${st.fullName}`}
                            title="Edit Data Siswa"
                            onClick={() => openEditStudentModal(st)}
                            className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus siswa ${st.fullName}`}
                            title="Hapus Siswa"
                            onClick={() => handleDeleteStudent(st.id)}
                            className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB ADMIN BILLS: KELOLA & HAPUS TAGIHAN SISWA (KHUSUS SUPER ADMIN) */}
      {activeTab === 'bills' && isSuperAdmin && (
        <div className="space-y-6">
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  placeholder="Cari nama, NISN, atau judul..."
                  aria-label="Cari tagihan siswa"
                  className={`w-full pl-9 ${inputClass}`}
                />
              </div>
              <select
                aria-label="Filter jenis tagihan admin"
                value={billFilterType}
                onChange={(e) =>
                  setBillFilterType(e.target.value as 'all' | 'spp' | 'pengembangan' | 'ppdb')
                }
                className={inputClass}
              >
                <option value="all">Semua Jenis Tagihan</option>
                <option value="spp">SPP Bulanan</option>
                <option value="pengembangan">Dana Pengembangan</option>
                <option value="ppdb">Seragam PPDB</option>
              </select>
              <select
                aria-label="Filter kampus tagihan admin"
                value={billFilterCampus}
                onChange={(e) => setBillFilterCampus(e.target.value)}
                className={inputClass}
              >
                <option value="">Semua Kampus</option>
                <option value="1">Kampus 1</option>
                <option value="2">Kampus 2</option>
              </select>
              <select
                aria-label="Filter status tagihan admin"
                value={billFilterStatus}
                onChange={(e) => setBillFilterStatus(e.target.value)}
                className={inputClass}
              >
                <option value="">Semua Status</option>
                <option value="belum_lunas">Belum Lunas</option>
                <option value="cicilan">Cicilan</option>
                <option value="lunas">Lunas</option>
              </select>
            </div>
            <div className="text-xs text-slate-300">
              Hak Edit &amp; Hapus Tagihan aktif khusus untuk <span className="font-semibold text-white">Super Admin</span>.
            </div>
          </div>

          {billFilterType !== 'ppdb' && (
            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">
                  Tagihan SPP &amp; Dana Pengembangan ({adminBills.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
                    <tr>
                      <th className="text-left font-semibold px-4 py-3">Siswa / NISN</th>
                      <th className="text-left font-semibold px-4 py-3">Kampus / Kelas</th>
                      <th className="text-left font-semibold px-4 py-3">Jenis</th>
                      <th className="text-left font-semibold px-4 py-3">Judul Tagihan</th>
                      <th className="text-right font-semibold px-4 py-3">Nominal</th>
                      <th className="text-right font-semibold px-4 py-3">Terbayar</th>
                      <th className="text-right font-semibold px-4 py-3">Sisa</th>
                      <th className="text-left font-semibold px-4 py-3">Status</th>
                      <th className="text-right font-semibold px-4 py-3">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {billsLoading ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                          Memuat daftar tagihan siswa...
                        </td>
                      </tr>
                    ) : adminBills.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                          Tidak ada tagihan SPP atau Pengembangan yang sesuai filter.
                        </td>
                      </tr>
                    ) : (
                      adminBills.map((b) => (
                        <tr key={b.id} className="hover:bg-white/[0.04] transition-colors">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-white">{b.studentName}</div>
                            <div className="text-xs text-slate-400 font-mono">{b.studentNisn}</div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-200">
                            {b.className} · Kampus {b.campus}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-semibold uppercase text-cyan-300">
                            {b.billType === 'spp' ? 'SPP' : 'Pengembangan'}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="text-white font-medium">{b.title}</div>
                            <div className="text-xs text-slate-400">Jatuh tempo: {b.dueDate}</div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-white">
                            {formatRupiah(b.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400">
                            {formatRupiah(b.paidAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400">
                            {formatRupiah(b.remainingAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                            {b.status === 'lunas' ? (
                              <span className="text-emerald-400">Lunas</span>
                            ) : b.status === 'cicilan' ? (
                              <span className="text-amber-400">Cicilan</span>
                            ) : (
                              <span className="text-rose-400">Belum Lunas</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`Edit tagihan ${b.title} ${b.studentName}`}
                                title="Edit Tagihan"
                                onClick={() => openEditBillModal(b)}
                                className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeleteBillId === b.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAdminBill(b)}
                                    className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteBillId(null)}
                                    className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Hapus tagihan ${b.title} ${b.studentName}`}
                                  title="Hapus Tagihan"
                                  onClick={() => setConfirmDeleteBillId(b.id)}
                                  className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(billFilterType === 'all' || billFilterType === 'ppdb') && (
            <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10">
                <h3 className="text-sm font-bold text-white">
                  Tagihan Seragam PPDB ({adminPpdbOrders.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-white/[0.05] border-b border-white/10 text-xs text-slate-300">
                    <tr>
                      <th className="text-left font-semibold px-4 py-3">Siswa / NISN</th>
                      <th className="text-left font-semibold px-4 py-3">Kampus / Kelas</th>
                      <th className="text-right font-semibold px-4 py-3">Total Seragam</th>
                      <th className="text-right font-semibold px-4 py-3">Beasiswa</th>
                      <th className="text-right font-semibold px-4 py-3">Tagihan Netto</th>
                      <th className="text-right font-semibold px-4 py-3">Terbayar</th>
                      <th className="text-right font-semibold px-4 py-3">Sisa</th>
                      <th className="text-left font-semibold px-4 py-3">Status</th>
                      <th className="text-right font-semibold px-4 py-3">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {adminPpdbOrders.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                          Tidak ada tagihan seragam PPDB yang sesuai filter.
                        </td>
                      </tr>
                    ) : (
                      adminPpdbOrders.map((o) => (
                        <tr key={o.id} className="hover:bg-white/[0.04] transition-colors">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-white">{o.studentName}</div>
                            <div className="text-xs text-slate-400 font-mono">{o.studentNisn}</div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-200">
                            {o.className} · Kampus {o.campus}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                            {formatRupiah(o.totalUniformAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-400">
                            {o.scholarshipAmount > 0 ? `-${formatRupiah(o.scholarshipAmount)}` : 'Rp 0'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-white">
                            {formatRupiah(o.netBillAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-400">
                            {formatRupiah(o.paidAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-400">
                            {formatRupiah(o.remainingAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-semibold whitespace-nowrap">
                            {o.status === 'lunas' ? (
                              <span className="text-emerald-400">Lunas</span>
                            ) : o.status === 'cicilan' ? (
                              <span className="text-amber-400">Cicilan</span>
                            ) : (
                              <span className="text-rose-400">Belum Lunas</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`Edit tagihan PPDB ${o.studentName}`}
                                title="Edit Tagihan PPDB"
                                onClick={() => openEditPpdbModal(o)}
                                className="p-1.5 text-blue-300 hover:bg-blue-500/15 rounded-lg cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeletePpdbId === o.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAdminPpdb(o)}
                                    className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-lg cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePpdbId(null)}
                                    className="px-2 py-1 text-[11px] bg-white/[0.08] text-slate-200 rounded-lg cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Hapus tagihan PPDB ${o.studentName}`}
                                  title="Hapus Tagihan PPDB"
                                  onClick={() => setConfirmDeletePpdbId(o.id)}
                                  className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SCHOOL PROFILE & DIGITAL SIGNATURES */}
      {activeTab === 'school' && school && (
        <form
          onSubmit={handleSaveSchool}
          className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-6 space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nama Yayasan</label>
              <input
                type="text"
                value={school.foundationName}
                onChange={(e) => setSchool({ ...school, foundationName: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nama Sekolah</label>
              <input
                type="text"
                value={school.schoolName}
                onChange={(e) => setSchool({ ...school, schoolName: e.target.value })}
                placeholder="Belum diisi"
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">NPSN</label>
              <input
                type="text"
                value={school.npsn}
                onChange={(e) => setSchool({ ...school, npsn: e.target.value })}
                className={`w-full ${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Kota (TTD Laporan)</label>
              <input
                type="text"
                value={school.city}
                onChange={(e) => setSchool({ ...school, city: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Alamat Lengkap</label>
              <input
                type="text"
                value={school.address}
                onChange={(e) => setSchool({ ...school, address: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Telepon</label>
              <input
                type="text"
                value={school.phone}
                onChange={(e) => setSchool({ ...school, phone: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Email & Website</label>
              <input
                type="text"
                value={school.email}
                onChange={(e) => setSchool({ ...school, email: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                value={school.headmasterName}
                onChange={(e) => setSchool({ ...school, headmasterName: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={school.headmasterNip}
                onChange={(e) => setSchool({ ...school, headmasterNip: e.target.value })}
                className={`w-full ${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Nama Bendahara Utama</label>
              <input
                type="text"
                value={school.mainTreasurerName}
                onChange={(e) => setSchool({ ...school, mainTreasurerName: e.target.value })}
                className={`w-full ${inputClass}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">NIP/NIY Bendahara Utama</label>
              <input
                type="text"
                value={school.mainTreasurerNip}
                onChange={(e) => setSchool({ ...school, mainTreasurerNip: e.target.value })}
                className={`w-full ${inputClass} font-mono`}
              />
            </div>
          </div>

          <SignatureLayoutEditor
            school={school}
            onChangeSchool={setSchool}
            onUploadImage={handleFileToDataUri}
          />

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setSchool({
                  ...school,
                  foundationName: '',
                  schoolName: '',
                  npsn: '',
                  city: '',
                  address: '',
                  phone: '',
                  email: '',
                  website: '',
                  headmasterName: '',
                  headmasterNip: '',
                  mainTreasurerName: '',
                  mainTreasurerNip: '',
                });
                setNotice(
                  'Semua kolom teks identitas dikosongkan (logo tetap dipertahankan). Klik "Simpan Pengaturan Kop & TTD" untuk menyimpan.'
                );
              }}
              className="px-4 py-2.5 text-sm font-medium bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
            >
              Kosongkan Teks Identitas
            </button>
            <button
              type="submit"
              className="btn-gradient px-5 py-2.5 text-sm font-semibold rounded-xl cursor-pointer"
            >
              Simpan Pengaturan Kop & TTD
            </button>
          </div>
        </form>
      )}

      {/* TAB 4: LOGS & DATABASE SCHEMA */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-white">Log Aktivitas Sistem Terbaru</h3>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead className="bg-white/[0.05] border-b border-white/10 text-slate-300">
                  <tr>
                    <th className="text-left px-4 py-2.5">Waktu</th>
                    <th className="text-left px-4 py-2.5">Pengguna</th>
                    <th className="text-left px-4 py-2.5">Modul</th>
                    <th className="text-left px-4 py-2.5">Aksi</th>
                    <th className="text-left px-4 py-2.5">Rincian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-white/[0.04]">
                      <td className="px-4 py-2 font-mono text-slate-300 whitespace-nowrap">
                        {l.createdAt}
                      </td>
                      <td className="px-4 py-2 font-medium text-white">{l.userName}</td>
                      <td className="px-4 py-2 text-slate-200">{l.module}</td>
                      <td className="px-4 py-2 font-mono text-blue-300">{l.action}</td>
                      <td className="px-4 py-2 text-slate-300">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/15 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Arsitektur Skema Database Relasional (13 Tabel Terintegrasi)
            </h3>
            <p className="text-xs text-slate-300">
              Relasi utama menggunakan <span className="font-mono text-blue-300">students.id / nisn</span> untuk menyatukan{' '}
              <span className="font-mono text-blue-300">ppdb_orders</span>, <span className="font-mono text-blue-300">bills (spp & pengembangan)</span>,
              dan pembatasan akses per <span className="font-mono text-blue-300">campus (1 | 2)</span> serta delegasi dinamis{' '}
              <span className="font-mono text-blue-300">user_permissions</span>.
            </p>
            <pre className="p-4 bg-slate-950/80 border border-white/10 text-slate-200 rounded-xl text-xs font-mono overflow-x-auto max-h-96">
              {schemaSql}
            </pre>
          </div>
        </div>
      )}

      {/* Modal Reset Kata Sandi Pengguna */}
      {resetTargetUser && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Kata Sandi Pengguna"
        >
          <form
            onSubmit={handleResetPasswordSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  Reset Kata Sandi Pengguna
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Akun: <span className="font-semibold text-white">{resetTargetUser.name}</span>{' '}
                  (<span className="font-mono text-cyan-300">@{resetTargetUser.username}</span>)
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal reset kata sandi"
                onClick={() => setResetTargetUser(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="reset-new-password"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Kata Sandi Baru (min. 6 karakter)
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  type={showResetPass ? 'text' : 'password'}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  required
                  minLength={6}
                  placeholder="Masukkan kata sandi baru"
                  className={`w-full pr-10 ${inputClass}`}
                />
                <button
                  type="button"
                  onClick={() => setShowResetPass((prev) => !prev)}
                  aria-label={showResetPass ? 'Sembunyikan sandi' : 'Lihat sandi'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-cyan-300 p-1 cursor-pointer"
                >
                  {showResetPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="reset-confirm-password"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Ulangi Kata Sandi Baru
              </label>
              <input
                id="reset-confirm-password"
                type={showResetPass ? 'text' : 'password'}
                value={resetConfirm}
                onChange={(e) => setResetConfirm(e.target.value)}
                required
                minLength={6}
                placeholder="Ketik ulang kata sandi baru"
                className={`w-full ${inputClass}`}
              />
            </div>

            {resetError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {resetError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={resetSaving}
                onClick={() => setResetTargetUser(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resetSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {resetSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Password Baru
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Data Akun */}
      {editTargetUser && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Data Akun Pengguna"
        >
          <form
            onSubmit={handleEditUserSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-lg p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Data Akun Pengguna
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Perbarui identitas, peran, atau status aktif akun.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit akun"
                onClick={() => setEditTargetUser(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NIP / NIY</label>
                <input
                  type="text"
                  value={editNip}
                  onChange={(e) => setEditNip(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Peran Utama</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  disabled={editTargetUser.id === currentUser.id}
                  className={`w-full ${inputClass} disabled:opacity-50`}
                >
                  {Object.entries(ROLE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-xs text-slate-200 px-3 py-2 bg-white/[0.04] border border-white/12 rounded-xl w-full cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editActive}
                    disabled={editTargetUser.id === currentUser.id}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="rounded accent-blue-500"
                  />
                  <span>Akun Aktif (Bisa Login)</span>
                </label>
              </div>
            </div>

            {editError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditTargetUser(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Data Kelas */}
      {editClassTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Data Kelas"
        >
          <form
            onSubmit={handleEditClassSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Data Kelas
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Perubahan jurusan atau kampus otomatis menyesuaikan siswa di kelas ini.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit kelas"
                onClick={() => setEditClassTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Kelas</label>
                <input
                  type="text"
                  value={editClassName}
                  onChange={(e) => setEditClassName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Tingkat</label>
                <input
                  type="text"
                  value={editClassGrade}
                  onChange={(e) => setEditClassGrade(e.target.value)}
                  placeholder="X / XI / XII"
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Jurusan</label>
                <select
                  value={editClassMajorId}
                  onChange={(e) => setEditClassMajorId(Number(e.target.value))}
                  className={`w-full ${inputClass}`}
                >
                  {majors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kampus</label>
                <select
                  value={editClassCampus}
                  onChange={(e) => setEditClassCampus(Number(e.target.value) as 1 | 2)}
                  className={`w-full ${inputClass}`}
                >
                  <option value={1}>Kampus 1</option>
                  <option value={2}>Kampus 2</option>
                </select>
              </div>
            </div>

            {editClassError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editClassError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editClassSaving}
                onClick={() => setEditClassTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editClassSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editClassSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Kelas
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Data Jurusan */}
      {editMajorTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Data Jurusan"
        >
          <form
            onSubmit={handleEditMajorSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Data Jurusan
                </h3>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit jurusan"
                onClick={() => setEditMajorTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kode Jurusan</label>
                <input
                  type="text"
                  value={editMajorCode}
                  onChange={(e) => setEditMajorCode(e.target.value)}
                  required
                  className={`w-full font-mono uppercase ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Jurusan Lengkap</label>
                <input
                  type="text"
                  value={editMajorName}
                  onChange={(e) => setEditMajorName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
            </div>

            {editMajorError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editMajorError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editMajorSaving}
                onClick={() => setEditMajorTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editMajorSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editMajorSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Jurusan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Data Siswa */}
      {editStudentTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Data Siswa"
        >
          <form
            onSubmit={handleEditStudentSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Data Siswa
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  Perbarui identitas, kelas, lokasi kampus, dan kontak wali siswa.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit siswa"
                onClick={() => setEditStudentTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NISN</label>
                <input
                  type="text"
                  value={esNisn}
                  onChange={(e) => setEsNisn(e.target.value)}
                  required
                  className={`w-full font-mono ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">NIS</label>
                <input
                  type="text"
                  value={esNis}
                  onChange={(e) => setEsNis(e.target.value)}
                  className={`w-full font-mono ${inputClass}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  value={esName}
                  onChange={(e) => setEsName(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Jenis Kelamin</label>
                <select
                  value={esGender}
                  onChange={(e) => setEsGender(e.target.value as 'L' | 'P')}
                  className={`w-full ${inputClass}`}
                >
                  <option value="L">Laki-laki (L)</option>
                  <option value="P">Perempuan (P)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kelas</label>
                <select
                  value={esClassId}
                  onChange={(e) => {
                    const cId = Number(e.target.value);
                    setEsClassId(cId);
                    const found = classes.find((c) => c.id === cId);
                    if (found) {
                      setEsMajorId(found.majorId);
                      setEsCampus(found.campus);
                    }
                  }}
                  className={`w-full ${inputClass}`}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Kampus {c.campus})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Kampus</label>
                <select
                  value={esCampus}
                  onChange={(e) => setEsCampus(Number(e.target.value) as 1 | 2)}
                  className={`w-full ${inputClass}`}
                >
                  <option value={1}>Kampus 1</option>
                  <option value={2}>Kampus 2</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Status Siswa</label>
                <select
                  value={esStatus}
                  onChange={(e) => setEsStatus(e.target.value as 'aktif' | 'lulus' | 'pindah')}
                  className={`w-full ${inputClass}`}
                >
                  <option value="aktif">Aktif</option>
                  <option value="lulus">Lulus</option>
                  <option value="pindah">Pindah</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Wali</label>
                <input
                  type="text"
                  value={esParentName}
                  onChange={(e) => setEsParentName(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">No. HP Wali</label>
                <input
                  type="text"
                  value={esParentPhone}
                  onChange={(e) => setEsParentPhone(e.target.value)}
                  className={`w-full font-mono ${inputClass}`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-xs text-slate-200 px-3 py-2 bg-white/[0.04] border border-white/12 rounded-xl cursor-pointer w-fit">
                  <input
                    type="checkbox"
                    checked={esIsPpdbNew}
                    onChange={(e) => setEsIsPpdbNew(e.target.checked)}
                    className="rounded accent-blue-500"
                  />
                  <span>Siswa Baru PPDB</span>
                </label>
              </div>
            </div>

            {editStudentError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editStudentError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editStudentSaving}
                onClick={() => setEditStudentTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editStudentSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editStudentSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Data Siswa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Tagihan SPP / Pengembangan (Khusus Super Admin) */}
      {isSuperAdmin && editBillTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Tagihan Siswa"
        >
          <form
            onSubmit={handleEditBillSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Tagihan ({editBillTarget.billType === 'spp' ? 'SPP' : 'Pengembangan'})
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  {editBillTarget.studentName} ({editBillTarget.studentNisn})
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit tagihan"
                onClick={() => setEditBillTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Judul Tagihan</label>
                <input
                  type="text"
                  value={editBillTitle}
                  onChange={(e) => setEditBillTitle(e.target.value)}
                  required
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={Math.max(1000, editBillTarget.paidAmount)}
                    value={editBillAmount}
                    onChange={(e) => setEditBillAmount(Number(e.target.value))}
                    required
                    className={`w-full font-mono ${inputClass}`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Jatuh Tempo</label>
                  <input
                    type="date"
                    value={editBillDueDate}
                    onChange={(e) => setEditBillDueDate(e.target.value)}
                    required
                    className={`w-full ${inputClass}`}
                  />
                </div>
                {editBillTarget.billType === 'spp' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Bulan</label>
                    <select
                      value={editBillMonth}
                      onChange={(e) => setEditBillMonth(Number(e.target.value))}
                      className={`w-full ${inputClass}`}
                    >
                      {MONTHS_ID.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className={editBillTarget.billType === 'spp' ? '' : 'col-span-2'}>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Tahun</label>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    value={editBillYear}
                    onChange={(e) => setEditBillYear(Number(e.target.value))}
                    required
                    className={`w-full font-mono ${inputClass}`}
                  />
                </div>
              </div>
            </div>

            {editBillError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editBillError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editBillSaving}
                onClick={() => setEditBillTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editBillSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editBillSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Tagihan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Tagihan PPDB (Khusus Super Admin) */}
      {isSuperAdmin && editPpdbTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#090e1a]/75 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Tagihan PPDB"
        >
          <form
            onSubmit={handleEditPpdbSubmit}
            className="bg-[#131c31]/95 backdrop-blur-2xl rounded-2xl border border-white/15 shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Pencil className="w-4 h-4 text-blue-400" />
                  Edit Tagihan PPDB
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  {editPpdbTarget.studentName} · Total Seragam: {formatRupiah(editPpdbTarget.totalUniformAmount)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal edit tagihan PPDB"
                onClick={() => setEditPpdbTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nama Beasiswa / Potongan</label>
                <input
                  type="text"
                  value={editPpdbScholarshipName}
                  onChange={(e) => setEditPpdbScholarshipName(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nominal Beasiswa (Rp)</label>
                <input
                  type="number"
                  min={0}
                  max={editPpdbTarget.totalUniformAmount}
                  value={editPpdbScholarshipAmount}
                  onChange={(e) => setEditPpdbScholarshipAmount(Number(e.target.value))}
                  className={`w-full font-mono ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Catatan</label>
                <input
                  type="text"
                  value={editPpdbNotes}
                  onChange={(e) => setEditPpdbNotes(e.target.value)}
                  className={`w-full ${inputClass}`}
                />
              </div>
            </div>

            {editPpdbError && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/15 border border-rose-400/30 rounded-xl text-xs text-rose-200"
              >
                {editPpdbError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={editPpdbSaving}
                onClick={() => setEditPpdbTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={editPpdbSaving}
                className="btn-gradient px-4 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {editPpdbSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Simpan Tagihan PPDB
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
