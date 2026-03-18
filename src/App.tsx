/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  doc, 
  query, 
  orderBy, 
  Timestamp, 
  getDocFromServer,
  deleteDoc
} from 'firebase/firestore';
import { 
  Plus, 
  Search, 
  User as UserIcon, 
  DollarSign, 
  History, 
  ChevronRight, 
  ArrowUpRight, 
  ArrowDownLeft, 
  Trash2,
  AlertCircle,
  X,
  Loader2,
  LayoutDashboard,
  Users
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format } from 'date-fns';
import { id } from 'date-fns/locale';

import { db, handleFirestoreError, OperationType } from './firebase';

// --- Utility ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount);
};

// --- Types ---
interface Employee {
  id: string;
  name: string;
  employeeId: string;
  department: string;
  totalDebt: number;
  totalPaid: number;
  balance: number;
  createdBy: string;
  createdAt: Timestamp;
}

interface Record {
  id: string;
  amount: number;
  description: string;
  date: Timestamp;
  createdBy: string;
  type: 'debt' | 'payment';
}

// --- Components ---

const ErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hasError, setHasError] = useState(false);
  const [errorInfo, setErrorInfo] = useState<string | null>(null);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      try {
        const parsed = JSON.parse(event.error.message);
        if (parsed.error) {
          setHasError(true);
          setErrorInfo(JSON.stringify(parsed, null, 2));
        }
      } catch {
        // Not a firestore error we care about here
      }
    };
    window.addEventListener('error', handleError);
    return () => window.removeEventListener('error', handleError);
  }, []);

  if (hasError) {
    return (
      <div className="min-h-screen bg-red-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl max-w-2xl w-full border border-red-100">
          <div className="flex items-center gap-3 text-red-600 mb-4">
            <AlertCircle className="w-8 h-8" />
            <h1 className="text-2xl font-bold">Terjadi Kesalahan Firestore</h1>
          </div>
          <p className="text-gray-600 mb-6">
            Aplikasi mengalami masalah saat mengakses database. Ini mungkin karena masalah izin atau koneksi.
          </p>
          <pre className="bg-gray-900 text-gray-100 p-4 rounded-lg overflow-auto text-xs mb-6 max-h-64">
            {errorInfo}
          </pre>
          <button 
            onClick={() => window.location.reload()}
            className="w-full bg-red-600 text-white py-3 rounded-xl font-semibold hover:bg-red-700 transition-colors"
          >
            Muat Ulang Aplikasi
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const Modal: React.FC<{ 
  isOpen: boolean; 
  onClose: () => void; 
  title: string; 
  children: React.ReactNode 
}> = ({ isOpen, onClose, title, children }) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
          />
          <motion.div 
            initial={{ scale: 0.95, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 20 }}
            className="relative bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-bottom border-gray-100 flex items-center justify-between">
              <h3 className="text-xl font-bold text-gray-900">{title}</h3>
              <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

// --- Main App ---

export default function App() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [records, setRecords] = useState<Record[]>([]);
  
  // Modals
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [recordType, setRecordType] = useState<'debt' | 'payment'>('debt');

  // Forms
  const [newEmployee, setNewEmployee] = useState({ name: '', employeeId: '', department: '' });
  const [newRecord, setNewRecord] = useState({ amount: '', description: '' });

  // Test Connection
  useEffect(() => {
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'employees'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Employee));
      setEmployees(data);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'employees');
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!selectedEmployee) {
      setRecords([]);
      return;
    }

    const debtsQ = query(collection(db, `employees/${selectedEmployee.id}/debts`), orderBy('date', 'desc'));
    const paymentsQ = query(collection(db, `employees/${selectedEmployee.id}/payments`), orderBy('date', 'desc'));

    const unsubscribeDebts = onSnapshot(debtsQ, (snapshot) => {
      const debts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), type: 'debt' } as Record));
      setRecords(prev => {
        const filtered = prev.filter(r => r.type !== 'debt');
        return [...filtered, ...debts].sort((a, b) => b.date.toMillis() - a.date.toMillis());
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `employees/${selectedEmployee.id}/debts`);
    });

    const unsubscribePayments = onSnapshot(paymentsQ, (snapshot) => {
      const payments = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), type: 'payment' } as Record));
      setRecords(prev => {
        const filtered = prev.filter(r => r.type !== 'payment');
        return [...filtered, ...payments].sort((a, b) => b.date.toMillis() - a.date.toMillis());
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `employees/${selectedEmployee.id}/payments`);
    });

    return () => {
      unsubscribeDebts();
      unsubscribePayments();
    };
  }, [selectedEmployee]);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const path = 'employees';
      await addDoc(collection(db, path), {
        ...newEmployee,
        totalDebt: 0,
        totalPaid: 0,
        balance: 0,
        createdBy: 'public_admin',
        createdAt: Timestamp.now()
      });
      setNewEmployee({ name: '', employeeId: '', department: '' });
      setIsEmployeeModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'employees');
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;

    const amount = Number(newRecord.amount);
    const path = `employees/${selectedEmployee.id}/${recordType}s`;

    try {
      await addDoc(collection(db, path), {
        amount,
        description: newRecord.description,
        date: Timestamp.now(),
        createdBy: 'public_admin'
      });

      // Update employee totals
      const empRef = doc(db, 'employees', selectedEmployee.id);
      const updates: any = {};
      if (recordType === 'debt') {
        updates.totalDebt = selectedEmployee.totalDebt + amount;
        updates.balance = selectedEmployee.balance + amount;
      } else {
        updates.totalPaid = selectedEmployee.totalPaid + amount;
        updates.balance = selectedEmployee.balance - amount;
      }
      await updateDoc(empRef, updates);

      // Update local selected employee state to reflect changes immediately in UI
      setSelectedEmployee(prev => prev ? { ...prev, ...updates } : null);
      
      setNewRecord({ amount: '', description: '' });
      setIsRecordModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleDeleteEmployee = async () => {
    if (!employeeToDelete) return;
    try {
      await deleteDoc(doc(db, 'employees', employeeToDelete.id));
      if (selectedEmployee?.id === employeeToDelete.id) setSelectedEmployee(null);
      setIsDeleteConfirmOpen(false);
      setEmployeeToDelete(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `employees/${employeeToDelete.id}`);
    }
  };

  const handleDeleteRecord = async (record: Record) => {
    if (!selectedEmployee) return;
    if (!window.confirm('Hapus catatan transaksi ini?')) return;

    try {
      const path = `employees/${selectedEmployee.id}/${record.type}s`;
      await deleteDoc(doc(db, path, record.id));

      // Update employee totals
      const empRef = doc(db, 'employees', selectedEmployee.id);
      const updates: any = {};
      if (record.type === 'debt') {
        updates.totalDebt = Math.max(0, selectedEmployee.totalDebt - record.amount);
        updates.balance = selectedEmployee.balance - record.amount;
      } else {
        updates.totalPaid = Math.max(0, selectedEmployee.totalPaid - record.amount);
        updates.balance = selectedEmployee.balance + record.amount;
      }
      await updateDoc(empRef, updates);
      setSelectedEmployee(prev => prev ? { ...prev, ...updates } : null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `employees/${selectedEmployee.id}/${record.type}s/${record.id}`);
    }
  };

  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => 
      emp.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      emp.employeeId.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [employees, searchQuery]);

  const stats = useMemo(() => {
    return employees.reduce((acc, emp) => ({
      totalDebt: acc.totalDebt + emp.totalDebt,
      totalPaid: acc.totalPaid + emp.totalPaid,
      totalBalance: acc.totalBalance + emp.balance,
    }), { totalDebt: 0, totalPaid: 0, totalBalance: 0 });
  }, [employees]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans">
        {/* Sidebar / Nav */}
        <nav className="fixed top-0 left-0 right-0 h-20 bg-white border-b border-slate-200 z-40 px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-200">
              <DollarSign className="w-6 h-6 text-white" />
            </div>
            <span className="text-xl font-bold tracking-tight hidden sm:block">Hutang Pegawai - Yons Carwash</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="bg-slate-100 px-4 py-2 rounded-xl">
              <span className="text-sm font-bold text-slate-600 uppercase tracking-wider">Admin Mode</span>
            </div>
          </div>
        </nav>

        <main className="pt-28 pb-12 px-6 max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* Left Column: Dashboard & List */}
            <div className="lg:col-span-8 space-y-8">
              
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {[
                  { label: 'Total Hutang', value: stats.totalDebt, icon: ArrowUpRight, color: 'text-red-600', bg: 'bg-red-50' },
                  { label: 'Total Dibayar', value: stats.totalPaid, icon: ArrowDownLeft, color: 'text-emerald-600', bg: 'bg-emerald-50' },
                  { label: 'Sisa Saldo', value: stats.totalBalance, icon: DollarSign, color: 'text-indigo-600', bg: 'bg-indigo-50' },
                ].map((stat, i) => (
                  <motion.div 
                    key={i}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.1 }}
                    className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm"
                  >
                    <div className={cn("w-12 h-12 rounded-2xl flex items-center justify-center mb-4", stat.bg)}>
                      <stat.icon className={cn("w-6 h-6", stat.color)} />
                    </div>
                    <p className="text-sm font-medium text-slate-500 mb-1">{stat.label}</p>
                    <p className="text-2xl font-bold text-slate-900">{formatCurrency(stat.value)}</p>
                  </motion.div>
                ))}
              </div>

              {/* Employee List Section */}
              <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-8 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-900">Daftar Pegawai</h2>
                    <p className="text-slate-500 text-sm">Kelola data dan riwayat hutang pegawai.</p>
                  </div>
                  <button 
                    onClick={() => setIsEmployeeModalOpen(true)}
                    className="bg-indigo-600 text-white px-6 py-3 rounded-2xl font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-100"
                  >
                    <Plus className="w-5 h-5" />
                    Tambah Pegawai
                  </button>
                </div>

                <div className="p-8">
                  <div className="relative mb-6">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input 
                      type="text"
                      placeholder="Cari nama atau ID pegawai..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-12 pr-4 py-4 bg-slate-50 border-none rounded-2xl focus:ring-2 focus:ring-indigo-500 transition-all"
                    />
                  </div>

                  <div className="space-y-3">
                    {filteredEmployees.length === 0 ? (
                      <div className="text-center py-12 bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200">
                        <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                        <p className="text-slate-500 font-medium">Tidak ada data pegawai ditemukan.</p>
                      </div>
                    ) : (
                      filteredEmployees.map((emp) => (
                        <motion.div 
                          key={emp.id}
                          layoutId={emp.id}
                          onClick={() => setSelectedEmployee(emp)}
                          className={cn(
                            "group p-5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between",
                            selectedEmployee?.id === emp.id 
                              ? "bg-indigo-50 border-indigo-200 ring-1 ring-indigo-200" 
                              : "bg-white border-slate-100 hover:border-indigo-100 hover:bg-slate-50"
                          )}
                        >
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-slate-100 rounded-xl flex items-center justify-center group-hover:bg-white transition-colors">
                              <UserIcon className="w-6 h-6 text-slate-400" />
                            </div>
                            <div>
                              <h4 className="font-bold text-slate-900">{emp.name}</h4>
                              <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">{emp.employeeId} • {emp.department}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-6">
                            <div className="text-right hidden sm:block">
                              <p className="text-sm font-bold text-slate-900">{formatCurrency(emp.balance)}</p>
                              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter">SISA HUTANG</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEmployeeToDelete(emp);
                                  setIsDeleteConfirmOpen(true);
                                }}
                                className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <ChevronRight className={cn("w-5 h-5 transition-colors", selectedEmployee?.id === emp.id ? "text-indigo-600" : "text-slate-300")} />
                            </div>
                          </div>
                        </motion.div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Detail View */}
            <div className="lg:col-span-4">
              <AnimatePresence mode="wait">
                {selectedEmployee ? (
                  <motion.div 
                    key={selectedEmployee.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden sticky top-28"
                  >
                    <div className="p-8 bg-slate-900 text-white relative overflow-hidden">
                      <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/20 rounded-full blur-3xl -mr-16 -mt-16" />
                      <div className="relative z-10">
                        <div className="flex justify-between items-start mb-6">
                          <div className="w-14 h-14 bg-white/10 backdrop-blur-md rounded-2xl flex items-center justify-center">
                            <UserIcon className="w-8 h-8 text-white" />
                          </div>
                          <button 
                            onClick={() => {
                              setEmployeeToDelete(selectedEmployee);
                              setIsDeleteConfirmOpen(true);
                            }}
                            className="p-2 hover:bg-red-500/20 text-white/40 hover:text-red-400 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>
                        <h3 className="text-2xl font-bold mb-1">{selectedEmployee.name}</h3>
                        <p className="text-slate-400 text-sm font-medium mb-6">{selectedEmployee.employeeId} • {selectedEmployee.department}</p>
                        
                        <div className="grid grid-cols-2 gap-4">
                          <div className="bg-white/5 p-4 rounded-2xl border border-white/10">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Total Hutang</p>
                            <p className="font-bold text-lg">{formatCurrency(selectedEmployee.totalDebt)}</p>
                          </div>
                          <div className="bg-white/5 p-4 rounded-2xl border border-white/10">
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Total Bayar</p>
                            <p className="font-bold text-lg">{formatCurrency(selectedEmployee.totalPaid)}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-8">
                      <div className="flex gap-3 mb-8">
                        <button 
                          onClick={() => { setRecordType('debt'); setIsRecordModalOpen(true); }}
                          className="flex-1 bg-red-50 text-red-600 py-4 rounded-2xl font-bold hover:bg-red-100 transition-all flex items-center justify-center gap-2"
                        >
                          <Plus className="w-4 h-4" />
                          Hutang
                        </button>
                        <button 
                          onClick={() => { setRecordType('payment'); setIsRecordModalOpen(true); }}
                          className="flex-1 bg-emerald-50 text-emerald-600 py-4 rounded-2xl font-bold hover:bg-emerald-100 transition-all flex items-center justify-center gap-2"
                        >
                          <Plus className="w-4 h-4" />
                          Bayar
                        </button>
                      </div>

                      <div className="flex items-center gap-2 mb-4">
                        <History className="w-4 h-4 text-slate-400" />
                        <h4 className="font-bold text-slate-900">Riwayat Transaksi</h4>
                      </div>

                      <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                        {records.length === 0 ? (
                          <p className="text-center py-8 text-slate-400 text-sm font-medium italic">Belum ada riwayat transaksi.</p>
                        ) : (
                          records.map((record) => (
                            <div key={record.id} className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-100">
                              <div className={cn(
                                "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                                record.type === 'debt' ? "bg-red-100 text-red-600" : "bg-emerald-100 text-emerald-600"
                              )}>
                                {record.type === 'debt' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownLeft className="w-5 h-5" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex justify-between items-start mb-1">
                                  <p className="font-bold text-slate-900 truncate">{record.description}</p>
                                  <div className="flex items-center gap-3">
                                    <p className={cn("font-bold text-sm shrink-0", record.type === 'debt' ? "text-red-600" : "text-emerald-600")}>
                                      {record.type === 'debt' ? '+' : '-'}{formatCurrency(record.amount)}
                                    </p>
                                    <button 
                                      onClick={() => handleDeleteRecord(record)}
                                      className="p-1 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded transition-all"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                  {format(record.date.toDate(), 'dd MMM yyyy • HH:mm', { locale: id })}
                                </p>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </motion.div>
                ) : (
                  <div className="bg-white rounded-[2rem] border border-slate-200 border-dashed p-12 text-center h-[600px] flex flex-col items-center justify-center sticky top-28">
                    <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6">
                      <LayoutDashboard className="w-10 h-10 text-slate-200" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">Pilih Pegawai</h3>
                    <p className="text-slate-400 max-w-[200px] mx-auto text-sm">Pilih pegawai dari daftar untuk melihat detail riwayat hutang.</p>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </main>

        {/* Modals */}
        <Modal 
          isOpen={isEmployeeModalOpen} 
          onClose={() => setIsEmployeeModalOpen(false)} 
          title="Tambah Pegawai Baru"
        >
          <form onSubmit={handleAddEmployee} className="space-y-5">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">Nama Lengkap</label>
              <input 
                required
                type="text"
                value={newEmployee.name}
                onChange={(e) => setNewEmployee({ ...newEmployee, name: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 transition-all"
                placeholder="Contoh: Budi Santoso"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">ID Pegawai</label>
                <input 
                  required
                  type="text"
                  value={newEmployee.employeeId}
                  onChange={(e) => setNewEmployee({ ...newEmployee, employeeId: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 transition-all"
                  placeholder="EMP-001"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">Departemen</label>
                <input 
                  required
                  type="text"
                  value={newEmployee.department}
                  onChange={(e) => setNewEmployee({ ...newEmployee, department: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 transition-all"
                  placeholder="IT / HR"
                />
              </div>
            </div>
            <button 
              type="submit"
              className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
            >
              Simpan Data Pegawai
            </button>
          </form>
        </Modal>

        <Modal 
          isOpen={isRecordModalOpen} 
          onClose={() => setIsRecordModalOpen(false)} 
          title={recordType === 'debt' ? 'Tambah Catatan Hutang' : 'Tambah Catatan Pembayaran'}
        >
          <form onSubmit={handleAddRecord} className="space-y-5">
            <div className="p-4 bg-slate-50 rounded-2xl mb-2">
              <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mb-1">Pegawai</p>
              <p className="font-bold text-slate-900">{selectedEmployee?.name}</p>
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">Jumlah (IDR)</label>
              <input 
                required
                type="number"
                value={newRecord.amount}
                onChange={(e) => setNewRecord({ ...newRecord, amount: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 transition-all text-lg font-bold"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">Keterangan</label>
              <textarea 
                required
                value={newRecord.description}
                onChange={(e) => setNewRecord({ ...newRecord, description: e.target.value })}
                className="w-full px-4 py-3 bg-slate-50 border-none rounded-xl focus:ring-2 focus:ring-indigo-500 transition-all min-h-[100px]"
                placeholder="Contoh: Pinjaman kasbon / Pembayaran cicilan ke-1"
              />
            </div>
            <button 
              type="submit"
              className={cn(
                "w-full text-white py-4 rounded-2xl font-bold transition-all shadow-lg",
                recordType === 'debt' ? "bg-red-600 hover:bg-red-700 shadow-red-100" : "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-100"
              )}
            >
              Konfirmasi {recordType === 'debt' ? 'Hutang' : 'Pembayaran'}
            </button>
          </form>
        </Modal>
        
        <Modal
          isOpen={isDeleteConfirmOpen}
          onClose={() => setIsDeleteConfirmOpen(false)}
          title="Konfirmasi Hapus"
        >
          <div className="text-center p-4">
            <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <Trash2 className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 mb-2">Hapus Data Pegawai?</h3>
            <p className="text-slate-500 mb-8">
              Anda akan menghapus data <span className="font-bold text-slate-900">{employeeToDelete?.name}</span>. 
              Semua catatan hutang dan pembayaran akan hilang permanen.
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setIsDeleteConfirmOpen(false)}
                className="flex-1 px-6 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all"
              >
                Batal
              </button>
              <button 
                onClick={handleDeleteEmployee}
                className="flex-1 px-6 py-4 bg-red-600 text-white rounded-2xl font-bold hover:bg-red-700 transition-all shadow-lg shadow-red-100"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </Modal>

        <style>{`
          .custom-scrollbar::-webkit-scrollbar {
            width: 6px;
          }
          .custom-scrollbar::-webkit-scrollbar-track {
            background: transparent;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb {
            background: #E2E8F0;
            border-radius: 10px;
          }
          .custom-scrollbar::-webkit-scrollbar-thumb:hover {
            background: #CBD5E1;
          }
        `}</style>
      </div>
    </ErrorBoundary>
  );
}
