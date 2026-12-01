import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Loader2,
  ShieldCheck,
  ShieldAlert,
  FileText,
  Download,
  Package,
  Boxes,
  Truck,
  CreditCard,
  Users,
  BarChart3,
  Sparkles,
  Trash2,
  Plus,
  LayoutDashboard,
  ShoppingCart,
  Verified,
  Wallet,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/context/CurrencyContext";
import { Link } from "react-router-dom";
import { LogOut, ScrollText, UserCog, Store } from "lucide-react";
import { logAudit, sanitizeText } from "@/lib/audit";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { catalog } from "@/data/catalog";
import { products as staticProducts } from "@/data/products";
import { ImagePlus, ChevronRight } from "lucide-react";
import { AgentsSection, UsersSection, HistorySection } from "@/components/admin/AdminPeople";
import { ProductsSection, OfferTargets, ExpensesSection, ConnectionsSection, AdminOwnerPanel, CompanyPanel, StockSection, AdminDocumentsPanel, AdminSalariesPanel, useInventory } from "@/components/admin/AdminBusiness";
import { Receipt, Plug } from "lucide-react";
import { OrderFulfillment } from "@/components/admin/OrderFulfillment";
import { bo, useBackofficeLang } from "@/lib/backofficeI18n";
import { isOrderCancellationAllowed } from "@/lib/backofficeRules";

const CATEGORIES = Array.from(new Set(catalog.flatMap((c) => c.items.map((i) => i.category))));
const subcategoriesOf = (cat: string) =>
  Array.from(new Set(catalog.flatMap((c) => c.items).filter((i) => i.category === cat && i.subcategory).map((i) => i.subcategory!)));
const ALL_SUBS = CATEGORIES.flatMap((c) => subcategoriesOf(c).map((s) => `${c} / ${s}`));
const ORDER_STATUSES = ["processing", "shipped", "delivered", "returned", "received"];
const selectCls = "w-full h-10 rounded-md border border-input bg-background px-3 text-sm";

const Chip = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: any }) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-3 py-1 rounded-full border text-xs transition-colors ${active ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
  >
    {bo(children)}
  </button>
);

type Tab =
  | "overview"
  | "orders"
  | "logistics"
  | "payments"
  | "products"
  | "stock"
  | "offers"
  | "clients"
  | "users"
  | "verification"
  | "withdrawals"
  | "activity"
  | "expenses"
  | "connections";

const TABS: { id: Tab; label: string; icon: any; perm: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, perm: "overview" },
  { id: "products", label: "Products", icon: Package, perm: "products" },
  { id: "stock", label: "Stock", icon: Boxes, perm: "stock" },
  { id: "payments", label: "Payments", icon: CreditCard, perm: "payments" },
  { id: "offers", label: "Special Offers", icon: Sparkles, perm: "offers" },
  { id: "orders", label: "Orders", icon: ShoppingCart, perm: "orders" },
  { id: "logistics", label: "Logistics", icon: Truck, perm: "logistics" },
  { id: "expenses", label: "Expenses", icon: Receipt, perm: "payments" },
  { id: "clients", label: "Users", icon: Users, perm: "users" },
  { id: "verification", label: "Verifications", icon: Verified, perm: "verification" },
  { id: "connections", label: "APIs & Connections", icon: Plug, perm: "agents" },
  { id: "users", label: "Administration", icon: UserCog, perm: "agents" },
  { id: "activity", label: "History", icon: ScrollText, perm: "history" },
];

const ORDER_BUCKETS: { key: string; label: string; statuses: string[] }[] = [
  { key: "stock", label: "In stock / preparing", statuses: ["pending", "processing", "paid", "confirmed"] },
  { key: "delivery", label: "On delivery", statuses: ["shipped", "on_delivery", "in_transit"] },
  { key: "received", label: "Received", statuses: ["delivered", "completed", "received"] },
  { key: "returned", label: "Returned", statuses: ["returned", "refunded", "cancelled"] },
];

const AdminPanel = () => {
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { format } = useCurrency();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const { lang: boLang, setLang: setBoLang } = useBackofficeLang();
  const [adminSub, setAdminSub] = useState<"admin" | "company" | "agents" | "documents" | "salaries">("admin");
  const { inventory, reloadInventory } = useInventory();
  const [busy, setBusy] = useState<string | null>(null);

  const [docs, setDocs] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [topups, setTopups] = useState<any[]>([]);
  const [txns, setTxns] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [offers, setOffers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [permRows, setPermRows] = useState<any[]>([]);
  const [wallets, setWallets] = useState<any[]>([]);
  const [allDocs, setAllDocs] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [newUser, setNewUser] = useState({ email: "", password: "", full_name: "" });

  const callAdminUsers = async (body: Record<string, unknown>, okMsg: string) => {
    const { data, error } = await supabase.functions.invoke("admin-users", { body });
    if (error || (data as any)?.error) {
      let msg = (data as any)?.error || error?.message;
      try { msg = (await (error as any)?.context?.json())?.error ?? msg; } catch { /* ignore */ }
      toast({ title: "Action failed", description: typeof msg === "string" ? msg : JSON.stringify(msg), variant: "destructive" });
      return false;
    }
    await logAudit(`user.${body.action}`, { entity: "auth.users", entityId: String(body.user_id ?? body.email ?? ""), details: {} });
    toast({ title: okMsg });
    refresh();
    return true;
  };
  const createUser = async () => {
    if (!newUser.email || newUser.password.length < 8) {
      toast({ title: "Email and a password of 8+ characters are required", variant: "destructive" });
      return;
    }
    if (await callAdminUsers({ action: "create", ...newUser, full_name: sanitizeText(newUser.full_name) }, "User created"))
      setNewUser({ email: "", password: "", full_name: "" });
  };
  const deleteUser = async (p: any) => {
    if (!confirm(`Permanently delete ${p.email}? This cannot be undone.`)) return;
    await callAdminUsers({ action: "delete", user_id: p.user_id }, "User deleted");
  };
  const editUser = async (p: any) => {
    const full_name = prompt("Full name", p.full_name || ""); if (full_name === null) return;
    const phone = prompt("Phone", p.phone || ""); if (phone === null) return;
    const city = prompt("City", p.city || ""); if (city === null) return;
    const home_address = prompt("Address", p.home_address || ""); if (home_address === null) return;
    await callAdminUsers({ action: "update", user_id: p.user_id, full_name: sanitizeText(full_name), phone: sanitizeText(phone), city: sanitizeText(city), home_address: sanitizeText(home_address) }, "Client updated");
  };

  const emptyProduct = { name: "", price: "", compare_price: "", category: "", subcategory: "", description: "" };
  const [newProduct, setNewProduct] = useState(emptyProduct);
  const [productFile, setProductFile] = useState<File | null>(null);
  const [newOffer, setNewOffer] = useState({ title: "", occasion: "", discount_pct: "", ends_at: "", description: "" });
  const [offerCats, setOfferCats] = useState<string[]>([]);
  const [offerSubs, setOfferSubs] = useState<string[]>([]);
  const [offerProds, setOfferProds] = useState<string[]>([]);
  const [offerProdSearch, setOfferProdSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [orderRange, setOrderRange] = useState<"all" | "day" | "week" | "month">("all");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [paySub, setPaySub] = useState("summary");
  const [logSub, setLogSub] = useState("overview");
  const [companies, setCompanies] = useState<any[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [newCompany, setNewCompany] = useState({ name: "", contact_phone: "", contact_email: "", price_per_delivery: "" });
  const toggleIn = (arr: string[], set: (v: string[]) => void, v: string) =>
    set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      navigate("/admin/login");
      return;
    }
    (async () => {
      const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const admin = !!roles?.some((r: any) => r.role === "admin");
      setIsAdmin(admin);
      if (admin) await refresh();
    })();
  }, [user, loading]);

  const refresh = async () => {
    const [d, w, o, p, pr, t, tx, j, of, rl, al] = await Promise.all([
      supabase.from("verification_documents").select("*").eq("status", "pending").order("created_at", { ascending: false }),
      supabase.from("withdrawal_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("orders").select("*").order("created_at", { ascending: false }),
      supabase.from("products").select("*").order("created_at", { ascending: false }),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("wallet_topups").select("*").order("created_at", { ascending: false }),
      supabase.from("wallet_transactions").select("*").order("created_at", { ascending: false }).limit(500),
      supabase.from("shipping_jobs").select("*").order("created_at", { ascending: false }),
      supabase.from("special_offers" as any).select("*").order("created_at", { ascending: false }),
      supabase.from("user_roles").select("*"),
      supabase.from("audit_logs" as any).select("*").order("created_at", { ascending: false }).limit(200),
    ]);
    const { data: dc } = await supabase.from("delivery_companies" as any).select("*").order("created_at", { ascending: false });
    setCompanies((dc as any[]) ?? []);
    const [pm, wl, ad] = await Promise.all([
      supabase.from("account_permissions" as any).select("*"),
      supabase.from("wallets").select("*"),
      supabase.from("verification_documents").select("*").order("created_at", { ascending: false }),
    ]);
    setPermRows((pm.data as any[]) ?? []);
    setWallets(wl.data ?? []);
    setAllDocs(ad.data ?? []);
    setRoles(rl.data ?? []);
    setAuditLogs((al.data as any[]) ?? []);
    setDocs(d.data ?? []);
    setWithdrawals(w.data ?? []);
    setOrders(o.data ?? []);
    setProducts(p.data ?? []);
    setProfiles(pr.data ?? []);
    setTopups(t.data ?? []);
    setTxns(tx.data ?? []);
    setJobs(j.data ?? []);
    setOffers((of.data as any[]) ?? []);
  };

  const myPerms = permRows.find((r) => r.user_id === user?.id && r.kind === "agent")?.permissions;
  const visibleTabs = isAdmin ? TABS : TABS.filter((t) => !myPerms?.sections || (myPerms.sections[t.perm] ?? "none") !== "none");

  const stats = useMemo(() => {
    const revenue = orders.reduce((a, o) => a + Number(o.total || 0), 0);
    const paidOnline = orders.filter((o) => o.payment_method !== "cod");
    const now = Date.now();
    const last30 = orders.filter((o) => now - new Date(o.created_at).getTime() < 30 * 864e5);
    return {
      revenue,
      orders: orders.length,
      last30Revenue: last30.reduce((a, o) => a + Number(o.total || 0), 0),
      last30Orders: last30.length,
      customers: profiles.length,
      avgBasket: orders.length ? revenue / orders.length : 0,
      onlineShare: orders.length ? (paidOnline.length / orders.length) * 100 : 0,
      topups: topups.reduce((a, t) => a + Number(t.amount || 0), 0),
      products: products.length,
    };
  }, [orders, profiles, topups, products]);

  const bucketCount = (statuses: string[]) =>
    orders.filter((o) => statuses.includes(String(o.status || "").toLowerCase())).length;

  const exportExcel = () => {
    const wb = XLSX.utils.book_new();
    const sheets: [string, any[]][] = [
      [
        "Summary",
        [
          { Metric: "Total revenue", Value: stats.revenue },
          { Metric: "Total orders", Value: stats.orders },
          { Metric: "Revenue (30 days)", Value: stats.last30Revenue },
          { Metric: "Orders (30 days)", Value: stats.last30Orders },
          { Metric: "Customers", Value: stats.customers },
          { Metric: "Average basket", Value: stats.avgBasket },
          { Metric: "Online payment share (%)", Value: stats.onlineShare },
          { Metric: "Wallet top-ups", Value: stats.topups },
          { Metric: "Products listed", Value: stats.products },
          ...ORDER_BUCKETS.map((b) => ({ Metric: b.label, Value: bucketCount(b.statuses) })),
        ],
      ],
      [
        "Orders",
        orders.map((o) => ({
          order_id: o.order_id,
          date: o.created_at,
          status: o.status,
          payment_method: o.payment_method,
          subtotal: o.subtotal,
          discount: o.discount_amount,
          total: o.total,
          deposit: o.deposit_amount,
          due_on_delivery: o.due_on_delivery,
          items: JSON.stringify(o.items),
          shipping: JSON.stringify(o.shipping_info),
        })),
      ],
      ["Products", products],
      [
        "Customers",
        profiles.map((p) => ({
          full_name: p.full_name,
          email: p.email,
          phone: p.phone,
          city: p.city,
          country: p.country,
          verified: p.is_verified,
          created_at: p.created_at,
        })),
      ],
      ["Payments", topups],
      ["WalletTransactions", txns],
      ["Logistics", jobs],
      ["SpecialOffers", offers],
      ["Withdrawals", withdrawals],
    ];
    sheets.forEach(([name, rows]) => {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{}]), name);
    });
    XLSX.writeFile(wb, `lamra-lux-data-${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast({ title: "Excel file downloaded", description: "Editable workbook with every dataset." });
  };

  const signedUrl = async (path: string) => {
    const { data } = await supabase.storage.from("verification-docs").createSignedUrl(path, 60);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  };

  const decideDoc = async (doc: any, decision: "approved" | "rejected") => {
    setBusy(doc.id);
    const { error } = await supabase
      .from("verification_documents")
      .update({ status: decision, reviewed_by: user!.id, reviewed_at: new Date().toISOString() })
      .eq("id", doc.id);
    if (!error && decision === "approved") {
      await supabase
        .from("profiles")
        .update({ is_verified: true, verified_at: new Date().toISOString() } as any)
        .eq("user_id", doc.user_id);
    }
    setBusy(null);
    await logAudit(`verification.${decision}`, { entity: "verification_documents", entityId: doc.id });
    toast({ title: `Document ${decision}` });
    refresh();
  };

  const decideWithdrawal = async (w: any, decision: "approved" | "rejected") => {
    setBusy(w.id);
    await supabase
      .from("withdrawal_requests")
      .update({ status: decision, processed_by: user!.id, processed_at: new Date().toISOString() })
      .eq("id", w.id);
    setBusy(null);
    await logAudit(`withdrawal.${decision}`, { entity: "withdrawal_requests", entityId: w.id, details: { amount: w.amount } });
    toast({ title: `Withdrawal ${decision}` });
    refresh();
  };

  const setOrderStatus = async (o: any, status: string) => {
    if (status === "cancelled" && !isOrderCancellationAllowed(o.status)) {
      return toast({ title: bo("Orders already received by customers cannot be cancelled."), variant: "destructive" });
    }
    setBusy(o.id);
    const { error } = await supabase.from("orders").update({ status }).eq("id", o.id);
    setBusy(null);
    if (error) return toast({ title: "Could not update status", description: error.message, variant: "destructive" });
    await logAudit("order.status_change", { entity: "orders", entityId: o.order_id ?? o.id, details: { status } });
    if (selectedOrder?.id === o.id) setSelectedOrder({ ...o, status });
    toast({ title: `Order ${o.order_id} → ${status}` });
    refresh();
  };

  const updateOrder = async (o: any, patch: Record<string, unknown>) => {
    const { error } = await supabase.from("orders").update(patch as any).eq("id", o.id);
    if (error) return toast({ title: "Could not update order", description: error.message, variant: "destructive" });
    await logAudit("order.update", { entity: "orders", entityId: o.order_id ?? o.id, details: patch });
    refresh();
  };

  const addCompany = async () => {
    if (!newCompany.name.trim()) return toast({ title: "Company name is required", variant: "destructive" });
    const { data: addedCompany, error } = await supabase.from("delivery_companies" as any).insert({
      name: sanitizeText(newCompany.name, 120),
      contact_phone: sanitizeText(newCompany.contact_phone, 40) || null,
      contact_email: sanitizeText(newCompany.contact_email, 160) || null,
      price_per_delivery: Number(newCompany.price_per_delivery || 0),
    } as any).select("*").single();
    if (error) return toast({ title: "Could not add company", description: error.message, variant: "destructive" });
    const companyRow = addedCompany as any;
    if (companyRow) setCompanies((current) => [companyRow, ...current.filter((company) => company.id !== companyRow.id)]);
    await logAudit("delivery_company.create", { entity: "delivery_companies", details: { name: newCompany.name } });
    setNewCompany({ name: "", contact_phone: "", contact_email: "", price_per_delivery: "" });
    refresh();
  };

  const deleteCompany = async (id: string) => {
    await supabase.from("delivery_companies" as any).delete().eq("id", id);
    await logAudit("delivery_company.delete", { entity: "delivery_companies", entityId: id });
    refresh();
  };

  const addProduct = async () => {
    if (!newProduct.category || !newProduct.name || !newProduct.price) {
      toast({ title: "Category, name and price are required", variant: "destructive" });
      return;
    }
    setBusy("new-product");
    let image: string | null = null;
    if (productFile) {
      const ext = productFile.name.split(".").pop() || "jpg";
      const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: upErr } = await supabase.storage.from("product-images").upload(path, productFile);
      if (upErr) {
        setBusy(null);
        return toast({ title: "Image upload failed", description: upErr.message, variant: "destructive" });
      }
      const { data: signed } = await supabase.storage.from("product-images").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
      image = signed?.signedUrl ?? null;
    }
    const { error } = await supabase.from("products").insert({
      name: sanitizeText(newProduct.name, 160),
      price: Number(newProduct.price),
      compare_price: newProduct.compare_price ? Number(newProduct.compare_price) : null,
      category: newProduct.category,
      subcategory: newProduct.subcategory || null,
      image,
      description: sanitizeText(newProduct.description) || null,
    } as any);
    setBusy(null);
    if (error) return toast({ title: "Could not add product", description: error.message, variant: "destructive" });
    await logAudit("product.create", { entity: "products", details: { name: newProduct.name } });
    setNewProduct(emptyProduct);
    setProductFile(null);
    toast({ title: "Product added" });
    refresh();
  };

  const removeProduct = async (id: string) => {
    setBusy(id);
    await supabase.from("products").delete().eq("id", id);
    setBusy(null);
    await logAudit("product.delete", { entity: "products", entityId: id });
    refresh();
  };

  const addOffer = async () => {
    if (!newOffer.title) return toast({ title: "Title is required", variant: "destructive" });
    setBusy("new-offer");
    const { error } = await supabase.from("special_offers" as any).insert({
      title: sanitizeText(newOffer.title, 160),
      occasion: sanitizeText(newOffer.occasion, 80) || null,
      description: sanitizeText(newOffer.description) || null,
      discount_pct: Number(newOffer.discount_pct || 0),
      ends_at: newOffer.ends_at ? new Date(newOffer.ends_at).toISOString() : null,
      created_by: user!.id,
      target_categories: offerCats,
      target_subcategories: offerSubs,
      target_products: offerProds,
    });
    setBusy(null);
    if (error) return toast({ title: "Could not create offer", description: error.message, variant: "destructive" });
    setNewOffer({ title: "", occasion: "", discount_pct: "", ends_at: "", description: "" });
    setOfferCats([]); setOfferSubs([]); setOfferProds([]);
    toast({ title: "Offer created" });
    refresh();
  };

  const toggleOffer = async (o: any) => {
    await supabase.from("special_offers" as any).update({ is_active: !o.is_active }).eq("id", o.id);
    refresh();
  };

  const deleteOffer = async (id: string) => {
    await supabase.from("special_offers" as any).delete().eq("id", id);
    await logAudit("offer.delete", { entity: "special_offers", entityId: id });
    refresh();
  };

  const roleFor = (uid: string) => roles.find((r) => r.user_id === uid)?.role ?? "user";

  const changeRole = async (uid: string, role: "admin" | "moderator" | "user") => {
    setBusy(uid);
    const existing = roles.filter((r) => r.user_id === uid);
    for (const r of existing) {
      await supabase.from("user_roles").delete().eq("id", r.id);
    }
    const { error } = await supabase.from("user_roles").insert({ user_id: uid, role });
    setBusy(null);
    if (error) {
      toast({ title: "Could not update role", description: error.message, variant: "destructive" });
      return;
    }
    await logAudit("user.role_change", { entity: "user_roles", entityId: uid, details: { role } });
    toast({ title: `Role set to ${role}` });
    refresh();
  };

  const filteredProfiles = profiles.filter((p) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (p.full_name || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q) ||
      (p.city || "").toLowerCase().includes(q)
    );
  });

  if (loading || isAdmin === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center px-6 text-center">
        <ShieldAlert className="h-12 w-12 mx-auto text-destructive mb-4" />
        <h1 className="text-2xl font-bold mb-2">{bo("Admin access required")}</h1>
        <p className="text-muted-foreground mb-6">{bo("You don't have permission to view this page.")}</p>
        <Button asChild variant="outline">
          <Link to="/">{bo("Back to store")}</Link>
        </Button>
      </div>
    );
  }

  const isCod = (o: any) => o.payment_method === "cod";
  const buyerName = (o: any) => {
    const s = o.shipping_info || {};
    return [s.firstName, s.lastName].filter(Boolean).join(" ") || s.full_name || s.name || "—";
  };
  const statusMatch = (o: any, f: string) => {
    const st = String(o.status || "").toLowerCase();
    if (f === "all") return true;
    if (f === "processing") return ["pending", "processing"].includes(st);
    return st === f;
  };
  const rangeMs = { all: Infinity, day: 864e5, week: 7 * 864e5, month: 30 * 864e5 }[orderRange];
  const filteredOrders = orders.filter(
    (o) => statusMatch(o, orderStatusFilter) && Date.now() - new Date(o.created_at).getTime() < rangeMs,
  );
  const goOrders = (status = "all") => { setOrderStatusFilter(status); setOrderRange("all"); setTab("orders"); };
  const sum = (arr: any[], k: string) => arr.reduce((a, x) => a + Number(x[k] || 0), 0);
  const companyName = (id?: string) => companies.find((c) => c.id === id)?.name ?? "—";

  const SubTabs = ({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: [string, string][] }) => (
    <div className="flex flex-wrap gap-2 mb-6">
      {bo(items.map(([k, l]) => <Chip key={k} active={value === k} onClick={() => onChange(k)}>{bo(l)}</Chip>))}
    </div>
  );
  const Stat = ({ label, value, onClick }: { label: string; value: any; onClick?: () => void }) => (
    <Card onClick={onClick} className={onClick ? "cursor-pointer hover:border-foreground transition-colors" : ""}>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{bo(label)}</p>
          {bo(onClick && <ChevronRight className="h-4 w-4 text-muted-foreground" />)}
        </div>
        <p className="text-2xl font-bold mt-1">{bo(value)}</p>
      </CardContent>
    </Card>
  );

  const renderContent = () => {
    switch (tab) {
      case "overview":
        return (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total revenue" value={format(stats.revenue)} onClick={() => { setPaySub("summary"); setTab("payments"); }} />
              <Stat label="Orders" value={stats.orders} onClick={() => goOrders()} />
              <Stat label="Revenue (30 days)" value={format(stats.last30Revenue)} onClick={() => { setOrderRange("month"); setOrderStatusFilter("all"); setTab("orders"); }} />
              <Stat label="Orders (30 days)" value={stats.last30Orders} onClick={() => { setOrderRange("month"); setOrderStatusFilter("all"); setTab("orders"); }} />
              <Stat label="Customers" value={stats.customers} onClick={() => setTab("users")} />
              <Stat label="Average basket" value={format(stats.avgBasket)} onClick={() => { setPaySub("orders"); setTab("payments"); }} />
              <Stat label="Online payments" value={`${stats.onlineShare.toFixed(0)}%`} onClick={() => { setPaySub("online"); setTab("payments"); }} />
              <Stat label="Wallet top-ups" value={format(stats.topups)} onClick={() => { setPaySub("topups"); setTab("payments"); }} />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>{bo("Order pipeline")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-4">
                {bo(ORDER_BUCKETS.map((b) => (
                  <button
                    key={b.key}
                    onClick={() => goOrders({ stock: "processing", delivery: "shipped", received: "delivered", returned: "returned" }[b.key] as string)}
                    className="text-left border border-border rounded-lg p-4 hover:border-foreground transition-colors"
                  >
                    <p className="text-sm text-muted-foreground flex justify-between">{bo(b.label)}<ChevronRight className="h-4 w-4" /></p>
                    <p className="text-2xl font-bold">{bo(bucketCount(b.statuses))}</p>
                  </button>
                )))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>{bo("Latest orders")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {bo(orders.slice(0, 5).map((o) => (
                  <button key={o.id} onClick={() => setSelectedOrder(o)} className="w-full flex justify-between items-center border border-border rounded-lg p-3 text-sm hover:border-foreground">
                    <span className="font-semibold">{bo(o.order_id)}</span>
                    <span className="text-muted-foreground">{bo(buyerName(o))}</span>
                    <span>{bo(format(o.total))}</span>
                    <Badge variant="outline">{bo(o.status)}</Badge>
                  </button>
                )))}
                {bo(orders.length === 0 && <p className="text-sm text-muted-foreground">{bo("No orders yet.")}</p>)}
              </CardContent>
            </Card>
          </div>
        );

      case "orders":
        return (
          <Card>
            <CardHeader className="space-y-4">
              <CardTitle>{bo("Orders (")}{bo(filteredOrders.length)}{bo(")")}</CardTitle>
              <div className="flex flex-wrap gap-2">
                {bo(["all", ...ORDER_STATUSES].map((s) => (
                  <Chip key={s} active={orderStatusFilter === s} onClick={() => setOrderStatusFilter(s)}>
                    {bo(s[0].toUpperCase() + s.slice(1))}{bo(" (")}{bo(orders.filter((o) => statusMatch(o, s)).length)}{bo(") ")}</Chip>
                )))}
              </div>
              <div className="flex flex-wrap gap-2">
                {bo((["all", "day", "week", "month"] as const).map((r) => (
                  <Chip key={r} active={orderRange === r} onClick={() => setOrderRange(r)}>
                    {bo({ all: "All time", day: "Today", week: "This week", month: "This month" }[r])}
                  </Chip>
                )))}
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {bo(filteredOrders.length === 0 ? (
                <p className="text-sm text-muted-foreground">{bo("No orders match these filters.")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-muted-foreground border-b border-border">
                      <th className="py-2 pr-3">{bo("Order")}</th>
                      <th className="py-2 pr-3">{bo("Date")}</th>
                      <th className="py-2 pr-3">{bo("Buyer")}</th>
                      <th className="py-2 pr-3">{bo("Total")}</th>
                      <th className="py-2 pr-3">{bo("Type")}</th>
                      <th className="py-2 pr-3">{bo("Delivery company")}</th>
                      <th className="py-2 pr-3">{bo("Status")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {bo(filteredOrders.map((o) => (
                      <tr key={o.id} className="border-b border-border hover:bg-muted/50 cursor-pointer" onClick={() => setSelectedOrder(o)}>
                        <td className="py-2 pr-3 font-semibold">{bo(o.order_id)}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{bo(new Date(o.created_at).toLocaleString())}</td>
                        <td className="py-2 pr-3">{bo(buyerName(o))}</td>
                        <td className="py-2 pr-3">{bo(format(o.total))}</td>
                        <td className="py-2 pr-3">
                          <Badge variant={isCod(o) ? "outline" : "default"}>{bo(isCod(o) ? "COD" : "Online")}</Badge>
                        </td>
                        <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                          <select
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            value={o.delivery_company_id ?? ""}
                            onChange={(e) => {
                              const company = companies.find((item) => item.id === e.target.value);
                              updateOrder(o, { delivery_company_id: e.target.value || null, ...(company && !Number(o.shipping_cost) ? { shipping_cost: company.price_per_delivery } : {}) });
                            }}
                          >
                            <option value="">{bo("— none —")}</option>
                            {bo(companies.map((company) => <option key={company.id} value={company.id}>{bo(company.name)}</option>))}
                          </select>
                        </td>
                        <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                          <select
                            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                            value={o.status === "pending" ? "processing" : o.status}
                            disabled={busy === o.id}
                            onChange={(e) => setOrderStatus(o, e.target.value)}
                          >
                            {bo([...ORDER_STATUSES, "cancelled"].map((s) => <option key={s} value={s} disabled={s === "cancelled" && !isOrderCancellationAllowed(o.status)}>{bo(s)}</option>))}
                          </select>
                        </td>
                        <td className="py-2"><ChevronRight className="h-4 w-4 text-muted-foreground" /></td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              ))}
            </CardContent>
          </Card>
        );

      case "logistics": {
        const shipped = orders.filter((o) => ["shipped", "delivered", "returned", "received"].includes(o.status));
        const codOrders = orders.filter((o) => isCod(o) && o.status === "delivered");
        const codToCollect = codOrders.filter((o) => !o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0);
        const codCollected = codOrders.filter((o) => o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0);
        const selectedCompany = companies.find((company) => company.id === selectedCompanyId);
        const companyOrders = selectedCompany ? orders.filter((o) => o.delivery_company_id === selectedCompany.id) : [];
        const companyCodOrders = companyOrders.filter((o) => isCod(o) && o.status === "delivered");
        return (
          <div>
            <SubTabs value={logSub} onChange={(next) => { setLogSub(next); setSelectedCompanyId(null); }} items={[["overview", "Overview"], ["companies", "Delivery companies"], ["shipments", "Shipments"], ["finance", "Shipping finance"], ["jobs", "Shipping jobs"]]} />
            {bo(logSub === "overview" && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="To prepare" value={orders.filter((o) => statusMatch(o, "processing")).length} onClick={() => goOrders("processing")} />
                <Stat label="On delivery" value={orders.filter((o) => o.status === "shipped").length} onClick={() => goOrders("shipped")} />
                <Stat label="Delivered" value={orders.filter((o) => o.status === "delivered").length} onClick={() => goOrders("delivered")} />
                <Stat label="Returned" value={orders.filter((o) => o.status === "returned").length} onClick={() => goOrders("returned")} />
                <Stat label="Return received" value={orders.filter((o) => o.status === "received").length} onClick={() => goOrders("received")} />
                <Stat label="Delivery companies" value={companies.length} onClick={() => setLogSub("companies")} />
                <Stat label="Shipping costs" value={format(sum(orders, "shipping_cost"))} onClick={() => setLogSub("finance")} />
                <Stat label="COD to collect" value={format(codToCollect)} onClick={() => setLogSub("finance")} />
              </div>
            ))}
            {bo(logSub === "shipments" && (
              <Card>
                <CardHeader><CardTitle>{bo("Shipments")}</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase text-muted-foreground border-b border-border">
                        <th className="py-2 pr-3">{bo("Order")}</th><th className="py-2 pr-3">{bo("Buyer / City")}</th><th className="py-2 pr-3">{bo("Status")}</th>
                        <th className="py-2 pr-3">{bo("Company")}</th><th className="py-2 pr-3">{bo("Shipping cost")}</th><th className="py-2 pr-3">{bo("COD settled")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bo(orders.map((o) => (
                        <tr key={o.id} className="border-b border-border">
                          <td className="py-2 pr-3 font-semibold cursor-pointer underline-offset-2 hover:underline" onClick={() => setSelectedOrder(o)}>{bo(o.order_id)}</td>
                          <td className="py-2 pr-3">{bo(buyerName(o))}{bo(" • ")}{bo(o.shipping_info?.city || "—")}</td>
                          <td className="py-2 pr-3"><Badge variant="outline">{bo(o.status)}</Badge></td>
                          <td className="py-2 pr-3">
                            <select className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={o.delivery_company_id ?? ""}
                              onChange={(e) => {
                                const c = companies.find((x) => x.id === e.target.value);
                                updateOrder(o, { delivery_company_id: e.target.value || null, ...(c && !Number(o.shipping_cost) ? { shipping_cost: c.price_per_delivery } : {}) });
                              }}>
                              <option value="">{bo("— none —")}</option>
                              {bo(companies.map((c) => <option key={c.id} value={c.id}>{bo(c.name)}</option>))}
                            </select>
                          </td>
                          <td className="py-2 pr-3">
                            <Input type="number" className="h-8 w-24" defaultValue={o.shipping_cost ?? 0}
                              onBlur={(e) => Number(e.target.value) !== Number(o.shipping_cost) && updateOrder(o, { shipping_cost: Number(e.target.value || 0) })} />
                          </td>
                          <td className="py-2 pr-3">
                            {bo(isCod(o) ? (
                              <Button size="sm" variant={o.cod_settled ? "default" : "outline"} onClick={() => updateOrder(o, { cod_settled: !o.cod_settled })}>
                                {bo(o.cod_settled ? "Settled" : "Pending")}
                              </Button>
                            ) : <span className="text-xs text-muted-foreground">{bo("Online")}</span>)}
                          </td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                  {bo(orders.length === 0 && <p className="text-sm text-muted-foreground">{bo("No orders yet.")}</p>)}
                </CardContent>
              </Card>
            ))}
            {bo(logSub === "companies" && (
              selectedCompany ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><h2 className="text-lg font-semibold">{bo(selectedCompany.name)}</h2><p className="text-sm text-muted-foreground">{bo("Delivery overview")}</p></div>
                    <Button variant="outline" onClick={() => setSelectedCompanyId(null)}>{bo("Back to delivery companies")}</Button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <Stat label="Shipments" value={companyOrders.length} />
                    <Stat label="Delivered" value={companyOrders.filter((o) => o.status === "delivered").length} />
                    <Stat label="Returned" value={companyOrders.filter((o) => o.status === "returned").length} />
                    <Stat label="Shipping costs" value={format(sum(companyOrders, "shipping_cost"))} />
                    <Stat label="COD to collect" value={format(companyCodOrders.filter((o) => !o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0))} />
                    <Stat label="COD collected" value={format(companyCodOrders.filter((o) => o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0))} />
                  </div>
                  <Card>
                    <CardHeader><CardTitle>{bo("Shipments")}</CardTitle></CardHeader>
                    <CardContent className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead><tr className="text-left text-xs uppercase text-muted-foreground border-b border-border"><th className="py-2 pr-3">{bo("Order")}</th><th className="py-2 pr-3">{bo("Buyer / City")}</th><th className="py-2 pr-3">{bo("Status")}</th><th className="py-2 pr-3">{bo("Shipping cost")}</th></tr></thead>
                        <tbody>{bo(companyOrders.map((o) => <tr key={o.id} className="border-b border-border"><td className="py-2 pr-3"><Button variant="link" className="h-auto p-0" onClick={() => setSelectedOrder(o)}>{bo(o.order_id)}</Button></td><td className="py-2 pr-3">{bo(buyerName(o))}{bo(" • ")}{bo(o.shipping_info?.city || "—")}</td><td className="py-2 pr-3"><Badge variant="outline">{bo(o.status)}</Badge></td><td className="py-2 pr-3">{bo(format(Number(o.shipping_cost || 0)))}</td></tr>))}</tbody>
                      </table>
                      {bo(companyOrders.length === 0 && <p className="py-3 text-sm text-muted-foreground">{bo("No orders assigned to this company yet.")}</p>)}
                    </CardContent>
                  </Card>
                </div>
              ) : (
              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle>{bo("Add a delivery company")}</CardTitle></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><Label>{bo("Name")}</Label><Input value={newCompany.name} onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })} /></div>
                    <div className="space-y-1"><Label>{bo("Price per delivery")}</Label><Input type="number" value={newCompany.price_per_delivery} onChange={(e) => setNewCompany({ ...newCompany, price_per_delivery: e.target.value })} /></div>
                    <div className="space-y-1"><Label>{bo("Phone")}</Label><Input value={newCompany.contact_phone} onChange={(e) => setNewCompany({ ...newCompany, contact_phone: e.target.value })} /></div>
                    <div className="space-y-1"><Label>{bo("Email")}</Label><Input value={newCompany.contact_email} onChange={(e) => setNewCompany({ ...newCompany, contact_email: e.target.value })} /></div>
                    <Button onClick={addCompany} className="sm:col-span-2"><Plus className="h-4 w-4 mr-2" />{bo(" Add company")}</Button>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle>{bo("Delivery companies (")}{bo(companies.length)}{bo(")")}</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    {bo(companies.length === 0 && <p className="text-sm text-muted-foreground">{bo("No delivery companies yet.")}</p>)}
                    {bo(companies.map((c) => {
                      const co = orders.filter((o) => o.delivery_company_id === c.id);
                      return (
                        <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 border border-border rounded-lg p-3">
                          <div>
                            <p className="font-semibold text-sm">{bo(c.name)}</p>
                            <p className="text-xs text-muted-foreground">
                              {bo(c.contact_phone || "—")}{bo(" • ")}{bo(c.contact_email || "—")}{bo(" • ")}{bo(format(c.price_per_delivery))}{bo(" / delivery ")}</p>
                            <p className="text-xs text-muted-foreground">
                              {bo(co.length)}{bo(" shipments • ")}{bo(co.filter((o) => o.status === "delivered").length)}{bo(" delivered • ")}{bo(co.filter((o) => o.status === "returned").length)}{bo(" returned • owed ")}{bo(format(sum(co, "shipping_cost")))}
                            </p>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => setSelectedCompanyId(c.id)}>{bo("View delivery overview")}</Button>
                          <Button size="sm" variant="destructive" onClick={() => deleteCompany(c.id)}><Trash2 className="h-4 w-4" /></Button>
                        </div>
                      );
                    }))}
                  </CardContent>
                </Card>
              </div>
              )
            ))}
            {bo(logSub === "finance" && (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Stat label="Total shipping costs" value={format(sum(orders, "shipping_cost"))} />
                  <Stat label="Shipments sent" value={shipped.length} />
                  <Stat label="COD to collect" value={format(codToCollect)} />
                  <Stat label="COD collected" value={format(codCollected)} />
                </div>
                <Card>
                  <CardHeader><CardTitle>{bo("By company")}</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    {bo([...companies, { id: undefined, name: "Unassigned" }].map((c: any) => {
                      const co = orders.filter((o) => (o.delivery_company_id ?? undefined) === c.id);
                      const cod = co.filter((o) => isCod(o) && o.status === "delivered");
                      return (
                        <div key={c.id ?? "none"} className="grid grid-cols-2 sm:grid-cols-5 gap-2 border border-border rounded-lg p-3 text-sm">
                          <span className="font-semibold">{bo(c.name)}</span>
                          <span>{bo(co.length)}{bo(" shipments")}</span>
                          <span>{bo("Costs ")}{bo(format(sum(co, "shipping_cost")))}</span>
                          <span>{bo("COD pending ")}{bo(format(cod.filter((o) => !o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0)))}</span>
                          <span>{bo("COD settled ")}{bo(format(cod.filter((o) => o.cod_settled).reduce((a, o) => a + Number(o.due_on_delivery ?? o.total ?? 0), 0)))}</span>
                        </div>
                      );
                    }))}
                  </CardContent>
                </Card>
              </div>
            ))}
            {bo(logSub === "jobs" && (
              <Card>
                <CardHeader><CardTitle>{bo("Shipping jobs (")}{bo(jobs.length)}{bo(")")}</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {bo(jobs.length === 0 && <p className="text-sm text-muted-foreground">{bo("No shipping jobs recorded.")}</p>)}
                  {bo(jobs.map((j) => (
                    <div key={j.id} className="border border-border rounded-lg p-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{bo(j.order_id || "—")}</span>
                        <Badge variant="outline">{bo(j.status)}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {bo(j.buyer_name || "—")}{bo(" • ")}{bo(j.destination || "—")}{bo(" • ")}{bo(new Date(j.created_at).toLocaleString())}
                      </p>
                    </div>
                  )))}
                </CardContent>
              </Card>
            ))}
          </div>
        );
      }

      case "payments": {
        const online = orders.filter((o) => !isCod(o));
        const cod = orders.filter(isCod);
        const paypal = orders.filter((o) => o.paypal_order_id || o.paypal_capture_id);
        const refunds = orders.filter((o) => ["returned", "received", "cancelled"].includes(o.status));
        const PayRow = ({ o }: { o: any }) => (
          <button onClick={() => setSelectedOrder(o)} className="w-full grid grid-cols-2 sm:grid-cols-5 gap-2 text-left border border-border rounded-lg p-3 text-sm hover:border-foreground">
            <span className="font-semibold">{bo(o.order_id)}</span>
            <span>{bo(format(o.total))}</span>
            <span className="text-muted-foreground">{bo(o.payment_method)}</span>
            <span className="text-muted-foreground">{bo(o.status)}</span>
            <span className="text-muted-foreground">{bo(new Date(o.created_at).toLocaleDateString())}</span>
          </button>
        );
        return (
          <div>
            <SubTabs value={paySub} onChange={setPaySub} items={[["summary", "Summary"], ["orders", "Order payments"], ["online", "Online"], ["cod", "Cash on delivery"], ["paypal", "PayPal"], ["refunds", "Returns & refunds"], ["topups", "Wallet top-ups"], ["wallet", "Wallet traffic"], ["withdrawals", "Withdrawals"]]} />
            {bo(paySub === "summary" && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="Gross revenue" value={format(stats.revenue)} onClick={() => setPaySub("orders")} />
                <Stat label="Online revenue" value={format(sum(online, "total"))} onClick={() => setPaySub("online")} />
                <Stat label="COD revenue" value={format(sum(cod, "total"))} onClick={() => setPaySub("cod")} />
                <Stat label="PayPal captured" value={format(sum(paypal, "total"))} onClick={() => setPaySub("paypal")} />
                <Stat label="Deposits collected" value={format(sum(orders, "deposit_amount"))} onClick={() => setPaySub("cod")} />
                <Stat label="Due on delivery" value={format(sum(orders, "due_on_delivery"))} onClick={() => setPaySub("cod")} />
                <Stat label="Discounts given" value={format(sum(orders, "discount_amount"))} onClick={() => setPaySub("orders")} />
                <Stat label="Returns / refunds" value={format(sum(refunds, "total"))} onClick={() => setPaySub("refunds")} />
                <Stat label="Shipping costs" value={format(sum(orders, "shipping_cost"))} onClick={() => { setLogSub("finance"); setTab("logistics"); }} />
                <Stat label="Net (revenue − refunds − shipping)" value={format(stats.revenue - sum(refunds, "total") - sum(orders, "shipping_cost"))} />
                <Stat label="Wallet top-ups" value={format(stats.topups)} onClick={() => setPaySub("topups")} />
                <Stat label="Withdrawals requested" value={format(sum(withdrawals, "amount"))} onClick={() => setPaySub("withdrawals")} />
              </div>
            ))}
            {bo(["orders", "online", "cod", "paypal", "refunds"].includes(paySub) && (
              <Card>
                <CardContent className="pt-6 space-y-2 max-h-[640px] overflow-y-auto">
                  {bo(({ orders, online, cod, paypal, refunds } as Record<string, any[]>)[paySub].map((o) => <PayRow key={o.id} o={o} />))}
                  {bo(({ orders, online, cod, paypal, refunds } as Record<string, any[]>)[paySub].length === 0 && (
                    <p className="text-sm text-muted-foreground">{bo("Nothing here yet.")}</p>
                  ))}
                </CardContent>
              </Card>
            ))}
            {bo(paySub === "topups" && (
              <Card>
                <CardHeader><CardTitle>{bo("Wallet top-ups (")}{bo(topups.length)}{bo(")")}</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {bo(topups.length === 0 && <p className="text-sm text-muted-foreground">{bo("No top-ups yet.")}</p>)}
                  {bo(topups.map((t) => (
                    <div key={t.id} className="flex justify-between border border-border rounded-lg p-3 text-sm">
                      <span>{bo(format(t.amount))} {bo(t.currency)}</span>
                      <span className="text-muted-foreground">{bo(t.status)}{bo(" • ")}{bo(new Date(t.created_at).toLocaleDateString())}</span>
                    </div>
                  )))}
                </CardContent>
              </Card>
            ))}
            {bo(paySub === "wallet" && (
              <Card>
                <CardHeader><CardTitle>{bo("Wallet traffic (")}{bo(txns.length)}{bo(")")}</CardTitle></CardHeader>
                <CardContent className="space-y-2 max-h-[640px] overflow-y-auto">
                  {bo(txns.length === 0 && <p className="text-sm text-muted-foreground">{bo("No wallet movements yet.")}</p>)}
                  {bo(txns.map((t) => (
                    <div key={t.id} className="flex justify-between border border-border rounded-lg p-3 text-sm">
                      <span>{bo(t.transaction_type)} <span className="text-muted-foreground">{bo("• ")}{bo(t.description || "")}</span></span>
                      <span className={Number(t.amount) < 0 ? "text-destructive" : ""}>{bo(format(t.amount))}</span>
                    </div>
                  )))}
                </CardContent>
              </Card>
            ))}
            {bo(paySub === "withdrawals" && (
              <Card>
                <CardHeader><CardTitle>{bo("Withdrawals (")}{bo(withdrawals.length)}{bo(")")}</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {bo(withdrawals.length === 0 && <p className="text-sm text-muted-foreground">{bo("No withdrawals yet.")}</p>)}
                  {bo(withdrawals.map((w) => (
                    <div key={w.id} className="flex justify-between border border-border rounded-lg p-3 text-sm">
                      <span>{bo(format(w.amount))}{bo(" • ")}{bo(w.method)}</span>
                      <span className="text-muted-foreground">{bo(w.status)}{bo(" • ")}{bo(new Date(w.created_at).toLocaleDateString())}</span>
                    </div>
                  )))}
                  <Button variant="outline" size="sm" onClick={() => setTab("withdrawals")}>{bo("Manage withdrawals")}</Button>
                </CardContent>
              </Card>
            ))}
          </div>
        );
      }

      case "stock":
        return <StockSection products={products} inventory={inventory} onInventoryChanged={reloadInventory} format={format} />;

      case "products":
        return <ProductsSection products={products} inventory={inventory} refresh={() => { refresh(); reloadInventory(); }} format={format} />;

      case "expenses":
        return <ExpensesSection format={format} />;

      case "connections":
        return <ConnectionsSection />;

      case "offers": {
        const productPool = [
          ...staticProducts.map((p) => ({ id: p.id, name: p.name, category: p.category })),
          ...products.map((p) => ({ id: p.id, name: p.name, category: p.category || "" })),
        ];
        const q = offerProdSearch.trim().toLowerCase();
        const visibleProds = productPool.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 40);
        const scopeLabel = (o: any) => {
          const n = (o.target_categories?.length ?? 0) + (o.target_subcategories?.length ?? 0) + (o.target_products?.length ?? 0);
          if (!n) return "All products";
          return [
            o.target_categories?.length ? `${o.target_categories.length} categories` : "",
            o.target_subcategories?.length ? `${o.target_subcategories.length} sub-categories` : "",
            o.target_products?.length ? `${o.target_products.length} products` : "",
          ].filter(Boolean).join(", ");
        };
        const allSelected = !offerCats.length && !offerSubs.length && !offerProds.length;
        return (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>{bo("Create a special-occasion offer")}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{bo("Title")}</Label>
                  <Input value={newOffer.title} onChange={(e) => setNewOffer({ ...newOffer, title: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>{bo("Occasion")}</Label>
                  <Input placeholder={bo("Eid al-Fitr, 14 February…")} value={newOffer.occasion} onChange={(e) => setNewOffer({ ...newOffer, occasion: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>{bo("Discount (%)")}</Label>
                  <Input type="number" value={newOffer.discount_pct} onChange={(e) => setNewOffer({ ...newOffer, discount_pct: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>{bo("Ends on")}</Label>
                  <Input type="date" value={newOffer.ends_at} onChange={(e) => setNewOffer({ ...newOffer, ends_at: e.target.value })} />
                </div>

                <div className="sm:col-span-2 border border-border rounded-lg p-4">
                  <OfferTargets cats={offerCats} setCats={setOfferCats} subs={offerSubs} setSubs={setOfferSubs} prods={offerProds} setProds={setOfferProds} dbProducts={products} />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <Label>{bo("Description")}</Label>
                  <Textarea value={newOffer.description} onChange={(e) => setNewOffer({ ...newOffer, description: e.target.value })} />
                </div>
                <Button onClick={addOffer} disabled={busy === "new-offer"} className="sm:col-span-2">
                  <Sparkles className="h-4 w-4 mr-2" />{bo(" Create offer ")}</Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{bo("Offers (")}{bo(offers.length)}{bo(")")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {bo(offers.length === 0 && <p className="text-sm text-muted-foreground">{bo("No offers yet.")}</p>)}
                {bo(offers.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border border-border rounded-lg p-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{bo(o.title)}</span>
                        <Badge variant={o.is_active ? "default" : "outline"}>{bo(o.is_active ? "active" : "paused")}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {bo(o.occasion || "—")}{bo(" • ")}{bo(Number(o.discount_pct))}{bo("% • ")}{bo(scopeLabel(o))}{bo(" •")}{bo(" ")}
                        {bo(o.ends_at ? `until ${new Date(o.ends_at).toLocaleDateString()}` : "no end date")}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => toggleOffer(o)}>
                        {bo(o.is_active ? "Pause" : "Activate")}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => deleteOffer(o.id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )))}
              </CardContent>
            </Card>
          </div>
        );
      }

      case "verification":
        return (
          <Card>
            <CardHeader>
              <CardTitle>{bo("Verification queue (")}{bo(docs.length)}{bo(")")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {bo(docs.length === 0 && <p className="text-muted-foreground text-sm">{bo("No pending documents.")}</p>)}
              {bo(docs.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 border border-border rounded-lg p-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{bo(d.account_type)}</Badge>
                      <Badge variant="secondary">{bo(d.document_type)}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{bo(" User: ")}{bo(d.user_id)}{bo(" • ")}{bo(new Date(d.created_at).toLocaleString())}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => signedUrl(d.document_url)}>
                      <FileText className="h-4 w-4 mr-1" />{bo(" View ")}</Button>
                    <Button size="sm" onClick={() => decideDoc(d, "approved")} disabled={busy === d.id}>{bo(" Confirm ")}</Button>
                    <Button size="sm" variant="destructive" onClick={() => decideDoc(d, "rejected")} disabled={busy === d.id}>{bo(" Reject ")}</Button>
                  </div>
                </div>
              )))}
            </CardContent>
          </Card>
        );

      case "withdrawals":
        return (
          <Card>
            <CardHeader>
              <CardTitle>{bo("Withdrawal requests (")}{bo(withdrawals.length)}{bo(")")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {bo(withdrawals.length === 0 && <p className="text-muted-foreground text-sm">{bo("No withdrawals.")}</p>)}
              {bo(withdrawals.map((w) => (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 border border-border rounded-lg p-3">
                  <div>
                    <div className="font-semibold">
                      {bo(format(w.amount))} {bo(w.currency)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {bo(w.method)}{bo(" • ")}{bo(w.status)}{bo(" • ")}{bo(new Date(w.created_at).toLocaleString())}
                    </div>
                  </div>
                  {bo(w.status === "pending" && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => decideWithdrawal(w, "approved")} disabled={busy === w.id}>{bo(" Approve ")}</Button>
                      <Button size="sm" variant="destructive" onClick={() => decideWithdrawal(w, "rejected")} disabled={busy === w.id}>{bo(" Reject ")}</Button>
                    </div>
                  ))}
                </div>
              )))}
            </CardContent>
          </Card>
        );

      case "users":
        return (
          <div className="space-y-4">
            <div className="flex gap-2">
              {bo((["admin", "company", "agents", "documents", "salaries"] as const).map((k) => (
                <Chip key={k} active={adminSub === k} onClick={() => setAdminSub(k)}>{bo(k === "admin" ? "Admin" : k === "company" ? "Company" : k === "agents" ? "Agents" : k === "documents" ? "Documents & invoices" : "Salaries")}</Chip>
              )))}
            </div>
            {bo(adminSub === "admin" && <AdminOwnerPanel profiles={profiles} orders={orders} inventory={inventory} format={format} />)}
            {bo(adminSub === "company" && <CompanyPanel />)}
            {bo(adminSub === "agents" && <AgentsSection profiles={profiles} roles={roles} perms={permRows} callAdminUsers={callAdminUsers} refresh={refresh} format={format} currentUserId={user?.id} />)}
            {bo(adminSub === "documents" && <AdminDocumentsPanel orders={orders} format={format} />)}
            {bo(adminSub === "salaries" && <AdminSalariesPanel format={format} />)}
          </div>
        );

      case "clients":
        return <UsersSection profiles={profiles} roles={roles} perms={permRows} callAdminUsers={callAdminUsers} refresh={refresh} format={format}
          topups={topups} withdrawals={withdrawals} txns={txns} wallets={wallets} docs={allDocs} orders={orders} onDecideWithdrawal={decideWithdrawal} busy={busy} />;

      case "activity":
        return <HistorySection auditLogs={auditLogs} profiles={profiles} orders={orders} topups={topups} withdrawals={withdrawals} format={format} />;

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="flex min-h-screen">
        {/* Sidebar */}
        <aside className="hidden md:flex w-64 flex-col border-r border-border bg-card sticky top-0 h-screen">
          <div className="p-6 border-b border-border">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-gold/10 rounded-lg">
                <BarChart3 className="h-5 w-5 text-gold" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold">{bo("Back Office")}</h2>
                <p className="text-xs text-muted-foreground">{bo("Lamra Lux")}</p>
              </div>
            </div>
          </div>

          <nav className="flex-1 p-3 space-y-1">
            {bo(visibleTabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-body transition-colors ${
                    active
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {bo(t.label)}
                </button>
              );
            }))}
          </nav>

          <div className="p-4 border-t border-border space-y-2">
            <Button onClick={exportExcel} className="w-full" variant="outline">
              <Download className="h-4 w-4 mr-2" />{bo(" Download Excel ")}</Button>
            <Button asChild variant="ghost" className="w-full justify-start">
              <Link to="/">
                <Store className="h-4 w-4 mr-2" />{bo(" View store ")}</Link>
            </Button>
            <Button variant="ghost" className="w-full justify-start text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => setConfirmSignOut(true)}>
              <LogOut className="h-4 w-4 mr-2" />{bo(" Sign out ")}</Button>
          </div>
        </aside>

        {/* Main */}
        <main className="flex-1 min-w-0">
          <header className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b border-border px-6 py-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-6 w-6 text-gold" />
                <div>
                  <h1 className="text-2xl font-bold font-display">{bo("Lamra Lux Dashboard")}</h1>
                  <p className="text-xs text-muted-foreground">{bo("Manage traffic, orders, products, payments and offers.")}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-md border border-border overflow-hidden text-xs" translate="no">
                  {bo((["en", "fr"] as const).map((l) => (
                    <button key={l} onClick={() => setBoLang(l)} className={`px-2.5 py-1.5 ${boLang === l ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}>{bo(l.toUpperCase())}</button>
                  )))}
                </div>
                <Badge variant="outline" className="font-body">{bo("Admin")}</Badge>
                <Button onClick={exportExcel} className="hidden sm:flex" variant="outline">
                  <Download className="h-4 w-4 mr-2" />{bo(" Download Excel ")}</Button>
              </div>
            </div>
          </header>

          {/* Mobile tab selector */}
          <div className="md:hidden p-4 border-b border-border overflow-x-auto">
            <div className="flex gap-2 min-w-max">
              {bo(visibleTabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm whitespace-nowrap ${
                      tab === t.id
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {bo(t.label)}
                  </button>
                );
              }))}
            </div>
          </div>

          <div className="p-4 sm:p-6 lg:p-8 max-w-7xl">
            {bo(renderContent())}
          </div>
        </main>
      </div>

      <AlertDialog open={confirmSignOut} onOpenChange={setConfirmSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{bo("Sign out of the Back Office?")}</AlertDialogTitle>
            <AlertDialogDescription>{bo("You will need to sign in again to manage the store.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{bo("Cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => signOut()}>{bo(" Sign out ")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!selectedOrder} onOpenChange={(o) => !o && setSelectedOrder(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {bo(selectedOrder && (() => {
            const o = selectedOrder;
            const s = o.shipping_info || {};
            const buyer = profiles.find((p) => p.user_id === o.user_id);
            const rows: [string, any][] = [
              ["Buyer", buyerName(o)],
              ["Phone", s.phone || buyer?.phone],
              ["Email", s.email || buyer?.email],
              ["Address", s.address || buyer?.home_address],
              ["City", s.city || buyer?.city],
              ["Postal code", s.postalCode || s.zip],
              ["Country", s.country || buyer?.country],
              ["Notes", s.notes],
              ["Payment", isCod(o) ? "Cash on delivery" : `Online (${o.payment_method})`],
              ["Subtotal", format(o.subtotal)],
              ["Discount", format(o.discount_amount || 0)],
              ["Total", format(o.total)],
              ["Deposit paid", o.deposit_amount ? format(o.deposit_amount) : null],
              ["Due on delivery", o.due_on_delivery ? format(o.due_on_delivery) : null],
              ["PayPal capture", o.paypal_capture_id],
              ["Delivery company", o.delivery_company_id ? companyName(o.delivery_company_id) : null],
              ["Shipping cost", Number(o.shipping_cost) ? format(o.shipping_cost) : null],
              ["Placed on", new Date(o.created_at).toLocaleString()],
            ];
            const items: any[] = Array.isArray(o.items) ? o.items : [];
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">{bo(" Order ")}{bo(o.order_id)} <Badge variant="outline">{bo(o.status)}</Badge>
                  </DialogTitle>
                </DialogHeader>
                <div className="flex flex-wrap gap-2">
                  {bo([...ORDER_STATUSES, "cancelled"].map((st) => (
                    <Button key={st} size="sm" variant={o.status === st ? "default" : "outline"} disabled={busy === o.id || (st === "cancelled" && !isOrderCancellationAllowed(o.status))} title={st === "cancelled" && !isOrderCancellationAllowed(o.status) ? bo("Orders already received by customers cannot be cancelled.") : undefined} onClick={() => setOrderStatus(o, st)}>
                      {bo(st)}
                    </Button>
                  )))}
                </div>
                <OrderFulfillment order={o} companies={companies} format={format} onStatus={(st) => { setSelectedOrder({ ...o, status: st }); refresh(); }} onSaved={(patch) => { setSelectedOrder((current) => current?.id === o.id ? { ...current, ...patch } : current); refresh(); }} />
                <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  {bo(rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
                    <div key={k} className="border-b border-border py-1">
                      <p className="text-xs text-muted-foreground">{bo(k)}</p>
                      <p className="break-words">{bo(String(v))}</p>
                    </div>
                  )))}
                </div>
                <div>
                  <p className="font-semibold text-sm mb-2">{bo("Items (")}{bo(items.length)}{bo(")")}</p>
                  <div className="space-y-2">
                    {bo(items.map((it, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 border border-border rounded-lg p-2 text-sm">
                        <div className="flex items-center gap-3">
                          {bo(it.image && <img src={it.image} alt="" className="h-10 w-10 object-cover rounded" />)}
                          <span>{bo(it.name || it.product_name || it.id)}</span>
                        </div>
                        <span>{bo(it.quantity ?? 1)}{bo(" × ")}{bo(format(Number(it.price || 0)))}</span>
                      </div>
                    )))}
                  </div>
                </div>
              </>
            );
          })())}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPanel;
