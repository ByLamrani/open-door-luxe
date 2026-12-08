import { bo } from "@/lib/backofficeI18n";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, Minus, Trash2, ImagePlus, Loader2, ChevronRight, Plug, Eye, EyeOff, Crown, Boxes, ArrowDown, ArrowUp, Printer, FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { logAudit, sanitizeText } from "@/lib/audit";
import { catalog } from "@/data/catalog";
import { products as staticProducts } from "@/data/products";

const selectCls = "w-full h-10 rounded-md border border-input bg-background px-3 text-sm";
export const OWNER_EMAIL = "adil.lamrani.ejjouti@gmail.com";

/* Cluster (shown as "Category") -> catalog item (shown as "Sub-category").
   Products are still saved with the storefront's own category/subcategory values. */
const itemKey = (i: { category: string; subcategory?: string }) => `${i.category}|${i.subcategory ?? ""}`;
const clusterOfProduct = (category?: string, sub?: string) =>
  catalog.find((c) => c.items.some((i) => i.category === category && (i.subcategory ?? "") === (sub ?? "")))?.cluster
  ?? catalog.find((c) => c.items.some((i) => i.category === category))?.cluster ?? "";

const uploadImage = async (file: File) => {
  const ext = file.name.split(".").pop() || "jpg";
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("product-images").upload(path, file);
  if (error) throw error;
  const { data } = await supabase.storage.from("product-images").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
  return data?.signedUrl ?? null;
};

/* ---------------- Products ---------------- */
const emptyForm = { cluster: "", item: "", name: "", price: "", compare_price: "", buying_price: "", quantity: "", description: "" };

const ProductForm = ({ v, set, file, setFile, currentImage }: { v: any; set: (x: any) => void; file: File | null; setFile: (f: File | null) => void; currentImage?: string | null }) => {
  const cluster = catalog.find((c) => c.cluster === v.cluster);
  const price = Number(v.price || 0), cost = Number(v.buying_price || 0);
  const margin = price - cost;
  const onlineMargin = price * 0.92 - cost;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label>{bo("Category")}</Label>
        <select className={selectCls} value={v.cluster} onChange={(e) => set({ ...v, cluster: e.target.value, item: "" })}>
          <option value="">{bo("Select a category")}</option>
          {bo(catalog.map((c) => <option key={c.cluster} value={c.cluster}>{bo(c.cluster)}</option>))}
        </select>
      </div>
      <div className="space-y-1">
        <Label>{bo("Sub-category")}</Label>
        <select className={selectCls} value={v.item} disabled={!cluster} onChange={(e) => set({ ...v, item: e.target.value })}>
          <option value="">{bo(cluster ? "Select a sub-category" : "Choose a category first")}</option>
          {bo(cluster?.items.map((i) => <option key={i.path} value={itemKey(i)}>{bo(i.name)}</option>))}
        </select>
      </div>
      <div className="space-y-1 sm:col-span-2"><Label>{bo("Name")}</Label><Input value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></div>
      <div className="space-y-1"><Label>{bo("Buying price (cost)")}</Label><Input type="number" value={v.buying_price} onChange={(e) => set({ ...v, buying_price: e.target.value })} /></div>
      <div className="space-y-1"><Label>{bo("Selling price")}</Label><Input type="number" value={v.price} onChange={(e) => set({ ...v, price: e.target.value })} /></div>
      <div className="space-y-1"><Label>{bo("Comparative price (before discount)")}</Label><Input type="number" value={v.compare_price} onChange={(e) => set({ ...v, compare_price: e.target.value })} /></div>
      <div className="space-y-1"><Label>{bo("Quantity in stock ")}<span className="text-muted-foreground text-xs">{bo("(Back Office only)")}</span></Label><Input type="number" value={v.quantity} onChange={(e) => set({ ...v, quantity: e.target.value })} /></div>
      {bo(price > 0 && (
        <div className="sm:col-span-2 text-xs rounded-md bg-muted p-3 grid sm:grid-cols-2 gap-1">
          <span>{bo("Profit per item (cash on delivery): ")}<b>{bo(margin.toFixed(2))}</b></span>
          <span>{bo("Profit per item (online, −8% discount): ")}<b className={onlineMargin < 0 ? "text-destructive" : ""}>{bo(onlineMargin.toFixed(2))}</b></span>
        </div>
      ))}
      <div className="space-y-1 sm:col-span-2"><Label>{bo("Description")}</Label><Textarea value={v.description} onChange={(e) => set({ ...v, description: e.target.value })} /></div>
      <div className="space-y-1 sm:col-span-2">
        <Label>{bo("Picture")}</Label>
        <label className="flex items-center gap-4 border border-dashed border-border rounded-lg p-4 cursor-pointer hover:border-foreground">
          {bo(file ? <img src={URL.createObjectURL(file)} alt="Preview" className="h-16 w-16 object-cover rounded" />
            : currentImage ? <img src={currentImage} alt="Current" className="h-16 w-16 object-cover rounded" />
            : <ImagePlus className="h-8 w-8 text-muted-foreground" />)}
          <span className="text-sm text-muted-foreground">{bo(file ? file.name : "Click to upload a picture (JPG, PNG, WEBP)")}</span>
          <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>
    </div>
  );
};

export const ProductsSection = ({ products, inventory, refresh, format }: { products: any[]; inventory: any[]; refresh: () => any; format: (n: number) => string }) => {
  const { toast } = useToast();
  const [form, setForm] = useState<any>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<any | null>(null);
  const [editFile, setEditFile] = useState<File | null>(null);
  const inv = (id: string) => inventory.find((i) => i.product_id === id);

  const toRow = (v: any) => {
    const [category, subcategory] = String(v.item).split("|");
    return {
      name: sanitizeText(v.name, 160), price: Number(v.price),
      compare_price: v.compare_price ? Number(v.compare_price) : null,
      category, subcategory: subcategory || null, description: sanitizeText(v.description || "") || null,
    };
  };
  const saveInv = (id: string, v: any) =>
    supabase.from("product_inventory" as any).upsert({ product_id: id, quantity: Number(v.quantity || 0), buying_price: Number(v.buying_price || 0), updated_at: new Date().toISOString() } as any);

  const add = async () => {
    if (!form.item || !form.name || !form.price) return toast({ title: "Category, sub-category, name and price are required", variant: "destructive" });
    setBusy(true);
    try {
      const image = file ? await uploadImage(file) : null;
      const { data, error } = await supabase.from("products").insert({ ...toRow(form), image } as any).select("id").single();
      if (error) throw error;
      await saveInv(data.id, form);
      await logAudit("product.create", { entity: "products", entityId: data.id, details: { name: form.name } });
      setForm(emptyForm); setFile(null);
      toast({ title: "Product added" });
      refresh();
    } catch (e: any) { toast({ title: "Could not add product", description: e.message, variant: "destructive" }); }
    setBusy(false);
  };

  const open = (p: any) => {
    const i = inv(p.id);
    const cl = clusterOfProduct(p.category, p.subcategory);
    setEditFile(null);
    setEdit({ id: p.id, image: p.image, cluster: cl, item: `${p.category}|${p.subcategory ?? ""}`, name: p.name, price: String(p.price ?? ""), compare_price: p.compare_price ? String(p.compare_price) : "", buying_price: i ? String(i.buying_price) : "", quantity: i ? String(i.quantity) : "", description: p.description ?? "" });
  };

  const saveEdit = async () => {
    setBusy(true);
    try {
      const image = editFile ? await uploadImage(editFile) : edit.image;
      const { error } = await supabase.from("products").update({ ...toRow(edit), image } as any).eq("id", edit.id);
      if (error) throw error;
      await saveInv(edit.id, edit);
      await logAudit("product.update", { entity: "products", entityId: edit.id });
      toast({ title: "Product updated" }); setEdit(null); refresh();
    } catch (e: any) { toast({ title: "Could not save", description: e.message, variant: "destructive" }); }
    setBusy(false);
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this product?")) return;
    await supabase.from("products").delete().eq("id", id);
    await supabase.from("product_inventory" as any).delete().eq("product_id", id);
    await logAudit("product.delete", { entity: "products", entityId: id });
    setEdit(null); refresh();
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>{bo("Add a product")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <ProductForm v={form} set={setForm} file={file} setFile={setFile} />
          <Button onClick={add} disabled={busy} className="w-full">{bo(busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />)}{bo(" Add product")}</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{bo("Catalogue (")}{bo(products.length)}{bo(")")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {bo(products.length === 0 && <p className="text-sm text-muted-foreground">{bo("No products stored yet.")}</p>)}
          {bo(products.map((p) => {
            const i = inv(p.id);
            return (
              <button key={p.id} onClick={() => open(p)} className="w-full text-left flex items-center justify-between gap-3 border border-border rounded-lg p-3 hover:bg-muted">
                <div className="flex items-center gap-3">
                  {bo(p.image && <img src={p.image} alt={p.name} className="h-12 w-12 object-cover rounded" />)}
                  <div>
                    <p className="font-semibold text-sm">{bo(p.name)}</p>
                    <p className="text-xs text-muted-foreground">
                      {bo(format(p.price))}{bo(" • ")}{bo(clusterOfProduct(p.category, p.subcategory) || p.category)}{bo(" / ")}{bo(catalog.flatMap((c) => c.items).find((x) => x.category === p.category && (x.subcategory ?? "") === (p.subcategory ?? ""))?.name ?? p.subcategory ?? p.category)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={i && i.quantity > 0 ? "outline" : "destructive"}>{bo(i ? `${i.quantity} in stock` : "No stock set")}</Badge>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </button>
            );
          }))}
        </CardContent>
      </Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{bo("Edit product")}</DialogTitle></DialogHeader>
          {bo(edit && <>
            <ProductForm v={edit} set={setEdit} file={editFile} setFile={setEditFile} currentImage={edit.image} />
            <div className="flex gap-2">
              <Button onClick={saveEdit} disabled={busy} className="flex-1">{bo(busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />)}{bo(" Save changes")}</Button>
              <Button variant="destructive" onClick={() => remove(edit.id)}><Trash2 className="h-4 w-4 mr-1" />{bo(" Delete")}</Button>
            </div>
          </>)}
        </DialogContent>
      </Dialog>
    </div>
  );
};

/* ---------------- Offer targeting (organized) ---------------- */
const Chip = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: any }) => (
  <button type="button" onClick={onClick}
    className={`px-2.5 py-1 rounded-full border text-xs transition-colors ${active ? "bg-foreground text-background border-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{bo(children)}</button>
);

export const OfferTargets = ({ cats, setCats, subs, setSubs, prods, setProds, dbProducts }: {
  cats: string[]; setCats: (v: string[]) => void; subs: string[]; setSubs: (v: string[]) => void; prods: string[]; setProds: (v: string[]) => void; dbProducts: any[];
}) => {
  const [q, setQ] = useState("");
  const toggle = (arr: string[], set: (v: string[]) => void, v: string) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const pool = [...staticProducts.map((p) => ({ id: p.id, name: p.name, category: p.category })), ...dbProducts.map((p) => ({ id: p.id, name: p.name, category: p.category || "" }))];
  const all = !cats.length && !subs.length && !prods.length;
  const filtered = pool.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  const byCat = filtered.reduce<Record<string, typeof pool>>((m, p) => { (m[p.category || "Other"] ||= []).push(p); return m; }, {});
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>{bo("Applies to")}</Label>
        <Chip active={all} onClick={() => { setCats([]); setSubs([]); setProds([]); }}>{bo("All products")}</Chip>
      </div>
      <div className="grid lg:grid-cols-3 gap-3">
        <div className="border border-border rounded-lg p-3">
          <p className="text-xs font-semibold uppercase tracking-wider mb-3">{bo("1 · Categories ")}{bo(cats.length > 0 && `(${cats.length})`)}</p>
          <div className="space-y-3">
            {bo(catalog.map((c) => {
              const cs = Array.from(new Set(c.items.map((i) => i.category)));
              return (
                <div key={c.cluster}>
                  <p className="text-[11px] text-muted-foreground mb-1">{bo(c.cluster)}</p>
                  <div className="flex flex-wrap gap-1.5">{bo(cs.map((x) => <Chip key={x} active={cats.includes(x)} onClick={() => toggle(cats, setCats, x)}>{bo(x)}</Chip>))}</div>
                </div>
              );
            }))}
          </div>
        </div>
        <div className="border border-border rounded-lg p-3">
          <p className="text-xs font-semibold uppercase tracking-wider mb-3">{bo("2 · Sub-categories ")}{bo(subs.length > 0 && `(${subs.length})`)}</p>
          <div className="space-y-3">
            {bo(catalog.map((c) => {
              const items = c.items.filter((i) => i.subcategory);
              if (!items.length) return null;
              return (
                <div key={c.cluster}>
                  <p className="text-[11px] text-muted-foreground mb-1">{bo(c.cluster)}</p>
                  <div className="flex flex-wrap gap-1.5">{bo(items.map((i) => {
                    const key = `${i.category} / ${i.subcategory}`;
                    return <Chip key={key} active={subs.includes(key)} onClick={() => toggle(subs, setSubs, key)}>{bo(i.name)}</Chip>;
                  }))}</div>
                </div>
              );
            }))}
          </div>
        </div>
        <div className="border border-border rounded-lg p-3">
          <p className="text-xs font-semibold uppercase tracking-wider mb-3">{bo("3 · Products ")}{bo(prods.length > 0 && `(${prods.length})`)}</p>
          <Input placeholder={bo("Search a product…")} value={q} onChange={(e) => setQ(e.target.value)} className="mb-2 h-8" />
          <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
            {bo(Object.entries(byCat).map(([cat, list]) => (
              <div key={cat}>
                <p className="text-[11px] text-muted-foreground mb-1">{bo(cat)}</p>
                <div className="flex flex-wrap gap-1.5">{bo(list.map((p) => <Chip key={p.id} active={prods.includes(p.id)} onClick={() => toggle(prods, setProds, p.id)}>{bo(p.name)}</Chip>))}</div>
              </div>
            )))}
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{bo(all ? "Nothing selected — the offer applies to every product on the website." : "The offer applies only to the selected categories, sub-categories and products.")}</p>
    </div>
  );
};

/* ---------------- Profit helpers ---------------- */
export const orderProfit = (o: any, inventory: any[]) => {
  const items: any[] = Array.isArray(o.items) ? o.items : [];
  const cost = items.reduce((a, i) => a + Number(inventory.find((x) => x.product_id === String(i.id))?.buying_price ?? 0) * Number(i.quantity || 1), 0);
  const revenue = Number(o.total || 0);
  const shipping = Number(o.shipping_cost || 0);
  const discount = Number(o.discount_amount || 0);
  return { revenue, cost, shipping, discount, net: revenue - cost - shipping };
};

/* ---------------- Expenses ---------------- */
const EXP_CATS = ["Salaries", "Rent", "Bills (electricity, water, internet)", "Marketing", "Shipping", "Stock purchase", "Taxes", "Software", "Other"];
export const ExpensesSection = ({ format, onChange }: { format: (n: number) => string; onChange?: () => void }) => {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [f, setF] = useState({ category: "Salaries", label: "", amount: "", spent_on: new Date().toISOString().slice(0, 10), notes: "" });
  const [filter, setFilter] = useState("all");
  const load = async () => { const { data } = await supabase.from("expenses" as any).select("*").order("spent_on", { ascending: false }); setRows((data as any[]) ?? []); };
  useEffect(() => { load(); }, []);
  const add = async () => {
    if (!f.label || !f.amount) return toast({ title: "Label and amount are required", variant: "destructive" });
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("expenses" as any).insert({ ...f, label: sanitizeText(f.label, 160), notes: sanitizeText(f.notes) || null, amount: Number(f.amount), created_by: u.user?.id } as any);
    if (error) return toast({ title: "Could not save", description: error.message, variant: "destructive" });
    await logAudit("expense.create", { entity: "expenses", details: { amount: f.amount, category: f.category } });
    setF({ ...f, label: "", amount: "", notes: "" }); load(); onChange?.();
  };
  const del = async (id: string) => { if (!confirm("Delete this expense?")) return; await supabase.from("expenses" as any).delete().eq("id", id); load(); onChange?.(); };
  const shown = rows.filter((r) => filter === "all" || r.category === filter);
  const total = shown.reduce((a, r) => a + Number(r.amount), 0);
  const byCat = EXP_CATS.map((c) => [c, rows.filter((r) => r.category === c).reduce((a, r) => a + Number(r.amount), 0)] as const).filter(([, v]) => v > 0);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>{bo("Register an expense")}</CardTitle></CardHeader>
        <CardContent className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1"><Label>{bo("Type")}</Label><select className={selectCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{bo(EXP_CATS.map((c) => <option key={c}>{bo(c)}</option>))}</select></div>
          <div className="space-y-1"><Label>{bo("Label")}</Label><Input placeholder={bo("e.g. Salary — Fatima, October")} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Amount")}</Label><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Date")}</Label><Input type="date" value={f.spent_on} onChange={(e) => setF({ ...f, spent_on: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>{bo("Notes")}</Label><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
          <Button onClick={add} className="sm:col-span-2"><Plus className="h-4 w-4 mr-1" />{bo(" Add expense")}</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="gap-3">
          <CardTitle>{bo("Expenses — total ")}{bo(format(total))}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Chip active={filter === "all"} onClick={() => setFilter("all")}>{bo("All")}</Chip>
            {bo(EXP_CATS.map((c) => <Chip key={c} active={filter === c} onClick={() => setFilter(c)}>{bo(c)}</Chip>))}
          </div>
          {bo(byCat.length > 0 && <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">{bo(byCat.map(([c, v]) => <span key={c}>{bo(c)}{bo(": ")}<b className="text-foreground">{bo(format(v))}</b></span>))}</div>)}
        </CardHeader>
        <CardContent className="space-y-2">
          {bo(shown.length === 0 && <p className="text-sm text-muted-foreground">{bo("No expenses recorded.")}</p>)}
          {bo(shown.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 border border-border rounded-lg p-3 text-sm">
              <div><div className="font-medium">{bo(r.label)}</div><div className="text-xs text-muted-foreground">{bo(r.category)}{bo(" • ")}{bo(r.spent_on)}{bo(r.notes ? ` • ${r.notes}` : "")}</div></div>
              <div className="flex items-center gap-2"><span className="font-semibold text-destructive">{bo("−")}{bo(format(Number(r.amount)))}</span>
                <Button size="sm" variant="ghost" onClick={() => del(r.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div>
            </div>
          )))}
        </CardContent>
      </Card>
    </div>
  );
};

/* ---------------- APIs & Connections ---------------- */
type Preset = { id: string; name: string; group: string; fields: [string, string, boolean?][] };
const PRESETS: Preset[] = [
  { id: "supabase", name: "Supabase", group: "Database", fields: [["url", "Project URL"], ["anon_key", "Anon / publishable key"], ["service_key", "Service role key", true]] },
  { id: "whatsapp", name: "WhatsApp Business API", group: "Messaging", fields: [["phone_number_id", "Phone number ID"], ["business_account_id", "Business account ID"], ["access_token", "Access token", true]] },
  { id: "twilio", name: "Twilio (SMS)", group: "Messaging", fields: [["account_sid", "Account SID"], ["auth_token", "Auth token", true], ["from_number", "From number"]] },
  { id: "email_smtp", name: "Email (SMTP)", group: "Messaging", fields: [["host", "SMTP host"], ["port", "Port"], ["username", "Username"], ["password", "Password", true]] },
  { id: "meta", name: "Facebook / Instagram", group: "Social Media", fields: [["page_id", "Page ID"], ["instagram_id", "Instagram account ID"], ["access_token", "Access token", true]] },
  { id: "tiktok", name: "TikTok", group: "Social Media", fields: [["app_id", "App ID"], ["access_token", "Access token", true]] },
  { id: "x", name: "X (Twitter)", group: "Social Media", fields: [["api_key", "API key"], ["api_secret", "API secret", true], ["access_token", "Access token", true]] },
  { id: "amana", name: "Amana", group: "Delivery company", fields: [["account_id", "Account ID"], ["api_key", "API key", true], ["endpoint", "API URL"]] },
  { id: "aramex", name: "Aramex", group: "Delivery company", fields: [["account_number", "Account number"], ["username", "Username"], ["password", "Password", true], ["pin", "Account PIN", true]] },
  { id: "dhl", name: "DHL Express", group: "Delivery company", fields: [["account_number", "Account number"], ["api_key", "API key"], ["api_secret", "API secret", true]] },
  { id: "shipping_custom", name: "Other delivery company", group: "Delivery company", fields: [["company", "Company name"], ["endpoint", "API URL"], ["api_key", "API key", true]] },
  { id: "paypal", name: "PayPal", group: "Payments", fields: [["client_id", "Client ID"], ["secret", "Secret", true]] },
  { id: "stripe", name: "Stripe", group: "Payments", fields: [["publishable_key", "Publishable key"], ["secret_key", "Secret key", true]] },
  { id: "cmi", name: "CMI (Moroccan cards)", group: "Payments", fields: [["merchant_id", "Merchant ID"], ["store_key", "Store key", true]] },
  { id: "ga4", name: "Google Analytics", group: "Analytics & Ads", fields: [["measurement_id", "Measurement ID (G-…)"], ["api_secret", "API secret", true]] },
  { id: "meta_pixel", name: "Meta Pixel", group: "Analytics & Ads", fields: [["pixel_id", "Pixel ID"], ["conversions_token", "Conversions API token", true]] },
  { id: "webhook", name: "Webhook", group: "Automation", fields: [["url", "Webhook URL"], ["secret", "Signing secret", true]] },
  { id: "n8n", name: "n8n / Zapier / Make", group: "Automation", fields: [["url", "Webhook URL"], ["api_key", "API key", true]] },
];

export const ConnectionsSection = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState<Preset | "custom" | null>(null);
  const [label, setLabel] = useState("");
  const [connectionCategory, setConnectionCategory] = useState("Other");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<{ k: string; v: string }[]>([{ k: "", v: "" }]);
  const [customName, setCustomName] = useState("");
  const [reveal, setReveal] = useState<string | null>(null);
  const call = async (body: any) => {
    const { data, error } = await supabase.functions.invoke("api-connections", { body });
    if (error || data?.error) throw new Error(data?.error || error?.message || "Error");
    return data;
  };
  const load = async () => { try { const d = await call({ action: "list" }); setRows(d.rows ?? []); } catch { setRows([]); } };
  useEffect(() => { load(); }, []);
  const groups = Array.from(new Set(PRESETS.map((p) => p.group)));
  const categories = [...groups, "Other"];

  const save = async () => {
    if (!label.trim()) return toast({ title: bo("Give this API a label (e.g. Aramex — Production)"), variant: "destructive" });
    if (!connectionCategory) return toast({ title: bo("Connection category *"), variant: "destructive" });
    let provider: string, pub: Record<string, string> = {}, sec: Record<string, string> = {};
    const category = connectionCategory;
    if (open === "custom") {
      if (!customName.trim()) return toast({ title: bo("Give the connection a name"), variant: "destructive" });
      provider = sanitizeText(customName, 80);
      custom.filter((c) => c.k.trim() && c.v.trim()).forEach((c) => { sec[sanitizeText(c.k, 80)] = c.v.trim(); });
    } else if (open) {
      provider = open.id;
      const missing = open.fields.filter(([k]) => !(vals[k] ?? "").trim());
      if (missing.length) return toast({ title: bo("Fill in every field"), description: missing.map(([, l]) => bo(l)).join(", "), variant: "destructive" });
      open.fields.forEach(([k, , secret]) => { (secret ? sec : pub)[k] = sanitizeText(vals[k], 4000); });
    } else return;
    try { await call({ action: "create", provider, category, label: sanitizeText(label, 80), public_fields: pub, secret_fields: sec }); }
    catch (e: any) { return toast({ title: bo("Could not save"), description: e.message, variant: "destructive" }); }
    toast({ title: bo("Connection saved"), description: bo("Secret keys are encrypted and can never be read back.") });
    setOpen(null); setLabel(""); setConnectionCategory("Other"); setVals({}); setCustom([{ k: "", v: "" }]); setCustomName(""); load();
  };
  const toggle = async (r: any) => { try { await call({ action: "toggle", id: r.id }); } catch {} load(); };
  const del = async (r: any) => { if (!confirm(bo("Remove this connection?"))) return; try { await call({ action: "delete", id: r.id }); } catch {} load(); };
  const nameOf = (id: string) => PRESETS.find((p) => p.id === id)?.name ?? id;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2"><Plug className="h-5 w-5" />{bo(" APIs & Connections")}</CardTitle>
          <Button onClick={() => { setOpen("custom"); setConnectionCategory("Other"); }}><Plus className="h-4 w-4 mr-1" />{bo(" Set a new connection")}</Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {bo(groups.map((g) => (
            <div key={g}>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{bo(g)}</p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {bo(PRESETS.filter((p) => p.group === g).map((p) => {
                  const n = rows.filter((r) => r.provider === p.id).length;
                  return (
                    <button key={p.id} onClick={() => { setOpen(p); setConnectionCategory(p.group); setVals({}); }} className="text-left border border-border rounded-lg p-3 hover:border-foreground">
                      <div className="font-medium text-sm">{bo(p.name)}</div>
                      <div className="text-xs text-muted-foreground">{bo(n ? `${n} connected` : "Connect")}</div>
                    </button>
                  );
                }))}
              </div>
            </div>
          )))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{bo("Saved connections (")}{bo(rows.length)}{bo(")")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {bo(rows.length === 0 && <p className="text-sm text-muted-foreground">{bo("Nothing connected yet.")}</p>)}
          {bo(rows.map((r) => (
            <div key={r.id} className="border border-border rounded-lg p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div><span className="font-medium">{bo(nameOf(r.provider))}</span>{bo(r.label && <span className="text-muted-foreground">{bo(" — ")}{bo(r.label)}</span>)} <Badge variant="outline" className="ml-1">{bo(r.category)}</Badge></div>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => toggle(r)}>{bo(r.is_active ? "Active" : "Paused")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => del(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
              </div>
              <div className="mt-2 grid sm:grid-cols-2 gap-x-4 text-xs text-muted-foreground">
                {bo(Object.entries(r.fields || {}).map(([k, v]) => <span key={k}>{bo(k)}{bo(": ")}<span className="font-mono">{bo(String(v))}</span></span>))}
                {bo(Object.entries(r.secret_hints || {}).map(([k, v]) => <span key={k}>{bo(k)}{bo(": ")}<span className="font-mono">{bo(String(v))}</span>{bo(" 🔒")}</span>))}
              </div>
            </div>
          )))}
        </CardContent>
      </Card>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{bo(open === "custom" ? "Set a new connection" : `Connect ${open ? (open as Preset).name : ""}`)}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {bo(open === "custom" && <div className="space-y-1"><Label>{bo("Platform name")}</Label><Input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder={bo("e.g. Glovo, Jumia, Odoo…")} /></div>)}
            <div className="space-y-1"><Label>{bo("Connection category *")}</Label><select className={selectCls} value={connectionCategory} onChange={(e) => setConnectionCategory(e.target.value)}>{bo(categories.map((c) => <option key={c} value={c}>{bo(c)}</option>))}</select></div>
            <div className="space-y-1"><Label>{bo("API label *")}</Label><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={bo("e.g. Aramex — Production")} /><p className="text-[11px] text-muted-foreground">{bo("The name used to recognise this API key in the BackOffice.")}</p></div>
            {bo(open && open !== "custom" && open.fields.map(([k, l, secret]) => (
              <div key={k} className="space-y-1"><Label className="flex items-center gap-2">{bo(l)}{bo(secret && <Badge variant="outline" className="text-[10px]">{bo("Encrypted")}</Badge>)}</Label><Input type={secret ? "password" : "text"} autoComplete="off" value={vals[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></div>
            )))}
            {bo(open === "custom" && <>
              {bo(custom.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <Input placeholder={bo("Field (e.g. api_key)")} value={c.k} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
                  <Input placeholder={bo("Value")} value={c.v} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
                </div>
              )))}
              <Button variant="outline" size="sm" onClick={() => setCustom([...custom, { k: "", v: "" }])}><Plus className="h-4 w-4 mr-1" />{bo(" Add field")}</Button>
            </>)}
            <p className="text-xs text-muted-foreground">{bo("Only admins can read saved connections.")}</p>
            <Button onClick={save} className="w-full">{bo("Save connection")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/* ---------------- Administration: Admin + Company ---------------- */
export const AdminOwnerPanel = ({ profiles, orders, inventory, format }: { profiles: any[]; orders: any[]; inventory: any[]; format: (n: number) => string }) => {
  const owner = profiles.find((p) => p.email?.toLowerCase() === OWNER_EMAIL);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [range, setRange] = useState<"all" | "month" | "week" | "day">("month");
  useEffect(() => { supabase.from("expenses" as any).select("*").then(({ data }) => setExpenses((data as any[]) ?? [])); }, []);
  const since = range === "all" ? 0 : Date.now() - ({ day: 1, week: 7, month: 30 } as const)[range] * 864e5;
  const os = orders.filter((o) => new Date(o.created_at).getTime() >= since && !["returned", "refunded", "cancelled"].includes(String(o.status)));
  const rows = os.map((o) => ({ o, ...orderProfit(o, inventory) }));
  const sum = (k: "revenue" | "cost" | "shipping" | "discount" | "net") => rows.reduce((a, r) => a + r[k], 0);
  const exp = expenses.filter((e) => new Date(e.spent_on).getTime() >= since).reduce((a, e) => a + Number(e.amount), 0);
  const net = sum("net") - exp;
  const Stat = ({ l, v, neg }: { l: string; v: number; neg?: boolean }) => (
    <div className="border border-border rounded-lg p-4"><p className="text-xs uppercase tracking-wider text-muted-foreground">{bo(l)}</p><p className={`text-xl font-bold ${neg ? "text-destructive" : ""}`}>{bo(format(v))}</p></div>
  );
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Crown className="h-5 w-5" />{bo(" Admin")}</CardTitle></CardHeader>
        <CardContent className="text-sm space-y-1">
          <p className="font-medium">{bo(owner?.full_name || "Adil Lamrani")} <Badge className="ml-1">{bo("Owner — cannot be removed")}</Badge> <Badge variant="outline">{bo("Full access")}</Badge></p>
          <p className="text-muted-foreground">{bo(OWNER_EMAIL)}{bo(owner?.phone ? ` • ${owner.phone}` : "")}{bo(owner?.city ? ` • ${owner.city}` : "")}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="gap-3">
          <CardTitle>{bo("Net profits")}</CardTitle>
          <div className="flex gap-2">{bo((["day", "week", "month", "all"] as const).map((r) => <Chip key={r} active={range === r} onClick={() => setRange(r)}>{bo(r === "all" ? "All time" : r === "day" ? "Today" : `This ${r}`)}</Chip>))}</div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Stat l="Sales" v={sum("revenue")} />
            <Stat l="Discounts given" v={sum("discount")} neg />
            <Stat l="Buying cost" v={sum("cost")} neg />
            <Stat l="Shipping" v={sum("shipping")} neg />
            <Stat l="Expenses" v={exp} neg />
            <Stat l="Net profit" v={net} neg={net < 0} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead><tr className="text-left text-xs uppercase text-muted-foreground border-b border-border"><th className="py-2">{bo("Order")}</th><th>{bo("Payment")}</th><th>{bo("Sale")}</th><th>{bo("Discount")}</th><th>{bo("Cost")}</th><th>{bo("Shipping")}</th><th>{bo("Profit")}</th></tr></thead>
              <tbody>{bo(rows.map((r) => (
                <tr key={r.o.id} className="border-b border-border/50"><td className="py-2">{bo(r.o.order_id)}</td><td>{bo(String(r.o.payment_method).startsWith("cod") ? "COD" : "Online")}</td>
                  <td>{bo(format(r.revenue))}</td><td className="text-muted-foreground">{bo("−")}{bo(format(r.discount))}</td><td className="text-muted-foreground">{bo("−")}{bo(format(r.cost))}</td><td className="text-muted-foreground">{bo("−")}{bo(format(r.shipping))}</td>
                  <td className={r.net < 0 ? "text-destructive font-medium" : "font-medium"}>{bo(format(r.net))}</td></tr>)))}
                {bo(rows.length === 0 && <tr><td colSpan={7} className="py-3 text-muted-foreground">{bo("No sales in this period.")}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{bo("Profit = sale (after online/quantity discounts) − buying price × quantity − shipping. Returned and cancelled orders are excluded. Set each product's buying price in Products for accurate figures.")}</p>
        </CardContent>
      </Card>
    </div>
  );
};

const COMPANY_FIELDS: [string, string][] = [
  ["name", "Company name"], ["legal_name", "Legal name"], ["ice", "ICE"], ["rc", "RC (trade register)"], ["if", "IF (tax ID)"], ["patente", "Patente"],
  ["address", "Address"], ["city", "City"], ["country", "Country"], ["phone", "Phone"], ["whatsapp", "WhatsApp"], ["email", "Email"], ["website", "Website"],
  ["instagram", "Instagram"], ["facebook", "Facebook"], ["tiktok", "TikTok"], ["x", "X (Twitter)"], ["youtube", "YouTube"], ["linkedin", "LinkedIn"],
  ["bank_name", "Bank"], ["rib", "RIB / IBAN"],
];
export const CompanyPanel = () => {
  const { toast } = useToast();
  const [d, setD] = useState<Record<string, string>>({});
  useEffect(() => { supabase.from("company_settings" as any).select("data").eq("id", 1).maybeSingle().then(({ data }) => setD(((data as any)?.data as any) ?? { name: "Lamra Lux", country: "Morocco" })); }, []);
  const save = async () => {
    const clean = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, sanitizeText(String(v ?? ""), 300)]));
    const { error } = await supabase.from("company_settings" as any).upsert({ id: 1, data: clean, updated_at: new Date().toISOString() } as any);
    if (error) return toast({ title: "Could not save", description: error.message, variant: "destructive" });
    await logAudit("company.update", { entity: "company_settings" });
    toast({ title: "Company info saved" });
  };
  const groups: [string, string[]][] = [
    ["Identity", ["name", "legal_name", "ice", "rc", "if", "patente"]],
    ["Address & contact", ["address", "city", "country", "phone", "whatsapp", "email", "website"]],
    ["Social media", ["instagram", "facebook", "tiktok", "x", "youtube", "linkedin"]],
    ["Banking", ["bank_name", "rib"]],
  ];
  const labelOf = (k: string) => COMPANY_FIELDS.find(([x]) => x === k)?.[1] ?? k;
  return (
    <Card>
      <CardHeader><CardTitle>{bo("Company")}</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {bo(groups.map(([g, ks]) => (
          <div key={g}>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">{bo(g)}</p>
            <div className="grid sm:grid-cols-2 gap-3">{bo(ks.map((k) => (
              <div key={k} className="space-y-1"><Label className="text-xs">{bo(labelOf(k))}</Label><Input value={d[k] ?? ""} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></div>
            )))}</div>
          </div>
        )))}
        <Button onClick={save}>{bo("Save company info")}</Button>
      </CardContent>
    </Card>
  );
};

export const useInventory = () => {
  const [inv, setInv] = useState<any[]>([]);
  const load = async () => { const { data } = await supabase.from("product_inventory" as any).select("*"); setInv((data as any[]) ?? []); };
  useEffect(() => { load(); }, []);
  return useMemo(() => ({ inventory: inv, reloadInventory: load }), [inv]);
};

/* ---------------- Stock management ---------------- */
export const StockSection = ({ products, inventory, onInventoryChanged, format }: {
  products: any[]; inventory: any[]; onInventoryChanged: () => Promise<unknown> | unknown; format: (n: number) => string;
}) => {
  const { toast } = useToast();
  const [view, setView] = useState("overview");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [movements, setMovements] = useState<any[]>([]);

  useEffect(() => {
    setDrafts(Object.fromEntries(products.map((product) => [
      product.id,
      String(inventory.find((row) => row.product_id === product.id)?.quantity ?? 0),
    ])));
  }, [products, inventory]);

  const loadMovements = async () => {
    const { data, error } = await supabase.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(200);
    if (error) return toast({ title: bo("Could not load stock movements"), description: error.message, variant: "destructive" });
    setMovements(data ?? []);
  };

  useEffect(() => {
    void loadMovements();
    // Load once when the Stock section opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = products.map((product) => {
    const stock = inventory.find((entry) => entry.product_id === product.id);
    return { product, stock, quantity: Number(stock?.quantity ?? 0), buyingPrice: Number(stock?.buying_price ?? 0) };
  });
  const lowRows = rows.filter((row) => row.quantity <= 5);
  const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);
  const stockCost = rows.reduce((sum, row) => sum + row.quantity * row.buyingPrice, 0);
  const retailValue = rows.reduce((sum, row) => sum + row.quantity * Number(row.product.price ?? 0), 0);
  const categoryRows = Object.entries(rows.reduce<Record<string, { units: number; cost: number; retail: number }>>((result, row) => {
    const category = clusterOfProduct(row.product.category, row.product.subcategory) || row.product.category || "Uncategorized";
    result[category] ??= { units: 0, cost: 0, retail: 0 };
    result[category].units += row.quantity;
    result[category].cost += row.quantity * row.buyingPrice;
    result[category].retail += row.quantity * Number(row.product.price ?? 0);
    return result;
  }, {})).map(([category, totals]) => ({ category, ...totals }));

  const saveQuantity = async (row: typeof rows[number], raw: string | number) => {
    const requested = Number(raw);
    if (!Number.isFinite(requested) || requested < 0) {
      return toast({ title: bo("Enter a valid stock quantity"), variant: "destructive" });
    }
    const quantity = Math.floor(requested);
    if (quantity === row.quantity) {
      setDrafts((current) => ({ ...current, [row.product.id]: String(quantity) }));
      return;
    }
    setSaving(row.product.id);
    const { error } = await supabase.from("product_inventory").upsert({
      product_id: row.product.id,
      quantity,
      buying_price: row.buyingPrice,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      setSaving(null);
      return toast({ title: bo("Could not update stock"), description: error.message, variant: "destructive" });
    }
    await logAudit("stock.adjust", { entity: "product_inventory", entityId: row.product.id, details: { from: row.quantity, to: quantity } });
    setDrafts((current) => ({ ...current, [row.product.id]: String(quantity) }));
    await onInventoryChanged();
    await loadMovements();
    setSaving(null);
  };

  const filteredRows = rows.filter((row) => `${row.product.name} ${row.product.category ?? ""} ${row.product.subcategory ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const productName = (id: string) => products.find((product) => product.id === id)?.name ?? id;
  const Stat = ({ label, value }: { label: string; value: string | number }) => (
    <Card><CardContent className="pt-5"><p className="text-xs uppercase tracking-wide text-muted-foreground">{bo(label)}</p><p className="mt-1 text-xl font-bold">{bo(value)}</p></CardContent></Card>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {bo(([ ["overview", "Stock overview"], ["inventory", "Inventory"], ["low", "Low stock"], ["movements", "Movements"], ["categories", "Categories"] ] as [string, string][]).map(([key, label]) => (
          <Chip key={key} active={view === key} onClick={() => setView(key)}>{bo(label)}</Chip>
        )))}
      </div>

      {bo(view === "overview" && <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Products tracked" value={rows.length} />
          <Stat label="Units in stock" value={totalUnits} />
          <Stat label="Stock cost value" value={format(stockCost)} />
          <Stat label="Retail value" value={format(retailValue)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button variant="outline" className="h-auto justify-between py-4" onClick={() => setView("low")}>
            <span className="text-left"><span className="block font-semibold">{bo("Low-stock items")}</span><span className="text-xs text-muted-foreground">{bo("At or below 5 units")}</span></span>
            <Badge variant="outline">{bo(lowRows.length)}</Badge>
          </Button>
          <Button variant="outline" className="h-auto justify-between py-4" onClick={() => setView("low")}>
            <span className="text-left"><span className="block font-semibold">{bo("Out of stock")}</span><span className="text-xs text-muted-foreground">{bo("Products with zero units")}</span></span>
            <Badge variant="destructive">{bo(rows.filter((row) => row.quantity === 0).length)}</Badge>
          </Button>
        </div>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Boxes className="h-5 w-5" />{bo("Recent stock movements")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {bo(movements.slice(0, 5).map((movement) => <MovementRow key={movement.id} movement={movement} name={productName(movement.product_id)} />))}
            {bo(movements.length === 0 && <p className="text-sm text-muted-foreground">{bo("No stock movements yet.")}</p>)}
          </CardContent>
        </Card>
      </div>)}

      {bo(view === "inventory" && <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{bo("Inventory (")}{bo(products.length)}{bo(")")}</CardTitle>
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={bo("Search products…")} className="sm:max-w-xs" />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th className="py-2 pr-3">{bo("Product")}</th><th className="pr-3">{bo("Category")}</th><th className="pr-3">{bo("Quantity")}</th><th className="pr-3">{bo("Buying price")}</th><th className="pr-3">{bo("Selling price")}</th><th className="pr-3">{bo("Margin per item")}</th><th>{bo("Stock value")}</th></tr></thead>
            <tbody>{bo(filteredRows.map((row) => (
              <tr key={row.product.id} className="border-b border-border/60">
                <td className="py-2 pr-3"><div className="flex items-center gap-2">{bo(row.product.image && <img src={row.product.image} alt="" className="h-9 w-9 rounded object-cover" />)}<span className="font-medium">{bo(row.product.name)}</span></div></td>
                <td className="pr-3">{bo(clusterOfProduct(row.product.category, row.product.subcategory) || row.product.category || "—")}</td>
                <td className="pr-3"><div className="flex items-center gap-1"><Button variant="outline" size="icon" className="h-8 w-8" aria-label={bo("Decrease stock")} disabled={saving === row.product.id || row.quantity === 0} onClick={() => void saveQuantity(row, Math.max(0, Number(drafts[row.product.id] ?? row.quantity) - 1))}><Minus className="h-3 w-3" /></Button><Input aria-label={bo("Quantity")} type="number" min="0" step="1" className="h-8 w-20 text-center" value={drafts[row.product.id] ?? String(row.quantity)} disabled={saving === row.product.id} onChange={(event) => setDrafts((current) => ({ ...current, [row.product.id]: event.target.value }))} onBlur={(event) => void saveQuantity(row, event.target.value)} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} /><Button variant="outline" size="icon" className="h-8 w-8" aria-label={bo("Increase stock")} disabled={saving === row.product.id} onClick={() => void saveQuantity(row, Number(drafts[row.product.id] ?? row.quantity) + 1)}><Plus className="h-3 w-3" /></Button></div></td>
                <td className="pr-3">{bo(format(row.buyingPrice))}</td><td className="pr-3">{bo(format(Number(row.product.price ?? 0)))}</td><td className="pr-3">{bo(format(Number(row.product.price ?? 0) - row.buyingPrice))}</td><td>{bo(format(row.quantity * row.buyingPrice))}</td>
              </tr>
            )))}</tbody>
          </table>
          {bo(filteredRows.length === 0 && <p className="py-4 text-sm text-muted-foreground">{bo("No products found.")}</p>)}
        </CardContent>
      </Card>)}

      {bo(view === "low" && <Card>
        <CardHeader><CardTitle>{bo("Low-stock items (quantity ≤ 5)")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {bo(lowRows.map((row) => <div key={row.product.id} className="flex flex-wrap items-center justify-between gap-3 border border-border rounded-md p-3">
            <div className="flex items-center gap-3">{bo(row.product.image && <img src={row.product.image} alt="" className="h-10 w-10 rounded object-cover" />)}<div><p className="font-medium">{bo(row.product.name)}</p><p className="text-xs text-muted-foreground">{bo(row.quantity === 0 ? "Out of stock" : "Quantity")}{bo(row.quantity === 0 ? "" : `: ${row.quantity}`)}</p></div></div>
            <Button size="sm" variant="outline" disabled={saving === row.product.id} onClick={() => void saveQuantity(row, row.quantity + 5)}><Plus className="mr-1 h-4 w-4" />{bo("Restock +5")}</Button>
          </div>))}
          {bo(lowRows.length === 0 && <p className="text-sm text-muted-foreground">{bo("No low-stock products.")}</p>)}
        </CardContent>
      </Card>)}

      {bo(view === "movements" && <Card>
        <CardHeader className="flex-row items-center justify-between"><CardTitle>{bo("Stock movements")}</CardTitle><Button size="sm" variant="outline" onClick={() => void loadMovements()}>{bo("Refresh")}</Button></CardHeader>
        <CardContent className="space-y-2">
          {bo(movements.map((movement) => <MovementRow key={movement.id} movement={movement} name={productName(movement.product_id)} />))}
          {bo(movements.length === 0 && <p className="text-sm text-muted-foreground">{bo("No stock movements yet.")}</p>)}
        </CardContent>
      </Card>)}

      {bo(view === "categories" && <Card>
        <CardHeader><CardTitle>{bo("Stock by category")}</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto"><table className="w-full min-w-[540px] text-sm">
          <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th className="py-2">{bo("Category")}</th><th>{bo("Units in stock")}</th><th>{bo("Stock cost value")}</th><th>{bo("Retail value")}</th></tr></thead>
          <tbody>{bo(categoryRows.map((row) => <tr key={row.category} className="border-b border-border/60"><td className="py-2 font-medium">{bo(row.category)}</td><td>{bo(row.units)}</td><td>{bo(format(row.cost))}</td><td>{bo(format(row.retail))}</td></tr>))}</tbody>
        </table>{bo(categoryRows.length === 0 && <p className="py-4 text-sm text-muted-foreground">{bo("No stock set for products yet.")}</p>)}</CardContent>
      </Card>)}
    </div>
  );
};

const MovementRow = ({ movement, name }: { movement: any; name: string }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 py-2 text-sm last:border-0">
    <div><p className="font-medium">{bo(name)}</p><p className="text-xs text-muted-foreground">{bo(movement.reason)}{bo(" • ")}{bo(new Date(movement.created_at).toLocaleString())}</p></div>
    <div className="text-right"><p className="font-semibold">{bo(movement.delta > 0 ? "+" : "")}{bo(movement.delta)} {bo(movement.movement_type === "in" ? <ArrowDown className="inline h-3 w-3" /> : <ArrowUp className="inline h-3 w-3" />)}</p><p className="text-xs text-muted-foreground">{bo(movement.previous_quantity)}{bo(" → ")}{bo(movement.new_quantity)}</p></div>
  </div>
);

/* ---------------- Administration documents ---------------- */
type PaperItem = { description: string; quantity: string; unitPrice: string };
const PAPER_TYPES = ["Invoice", "Quotation", "Delivery slip", "Purchase order", "Certificate of authenticity"];
const escapeHtml = (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export const AdminDocumentsPanel = ({ orders, format }: { orders: any[]; format: (n: number) => string }) => {
  const { toast } = useToast();
  const [company, setCompany] = useState<Record<string, string>>({ name: "Lamra Lux" });
  const [orderId, setOrderId] = useState("");
  const [draft, setDraft] = useState({ type: "Invoice", reference: `LL-${Date.now().toString().slice(-8)}`, date: new Date().toISOString().slice(0, 10), customer: "", email: "", phone: "", address: "", notes: "" });
  const [items, setItems] = useState<PaperItem[]>([{ description: "", quantity: "1", unitPrice: "0" }]);
  const total = items.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0), 0);

  useEffect(() => {
    supabase.from("company_settings" as any).select("data").eq("id", 1).maybeSingle().then(({ data }) => {
      const saved = (data as any)?.data;
      if (saved && typeof saved === "object") setCompany(saved);
    });
  }, []);

  const prefillOrder = (id: string) => {
    setOrderId(id);
    const order = orders.find((row) => row.id === id);
    if (!order) return;
    const shipping = order.shipping_info ?? {};
    const buyerName = [shipping.firstName, shipping.lastName].filter(Boolean).join(" ") || shipping.fullName || shipping.name || "";
    setDraft((current) => ({ ...current, reference: order.order_id || current.reference, customer: buyerName, email: shipping.email || "", phone: shipping.phone || "", address: [shipping.address, shipping.city, shipping.country].filter(Boolean).join(", ") }));
    const orderItems = Array.isArray(order.items) ? order.items : [];
    if (orderItems.length) setItems(orderItems.map((item: any) => ({ description: String(item.name || item.product_name || item.id || ""), quantity: String(item.quantity ?? 1), unitPrice: String(item.price ?? 0) })));
  };

  const printPaper = () => {
    if (!draft.customer.trim() || !draft.reference.trim() || !items.some((item) => item.description.trim())) {
      return toast({ title: bo("Add a reference, customer name and at least one item."), variant: "destructive" });
    }
    const printWindow = window.open("", "_blank");
    if (!printWindow) return toast({ title: bo("Allow pop-ups to print this document."), variant: "destructive" });
    const companyLines = [company.legal_name || company.name || "Lamra Lux", company.address, [company.city, company.country].filter(Boolean).join(", "), company.phone, company.email, company.website,
      company.ice ? `ICE: ${company.ice}` : "", company.rc ? `RC: ${company.rc}` : "", company.if ? `IF: ${company.if}` : "", company.patente ? `Patente: ${company.patente}` : ""].filter(Boolean);
    const itemRows = items.filter((item) => item.description.trim()).map((item) => `<tr><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.quantity)}</td><td>${escapeHtml(format(Number(item.unitPrice || 0)))}</td><td>${escapeHtml(format(Number(item.quantity || 0) * Number(item.unitPrice || 0)))}</td></tr>`).join("");
    const companyMarkup = companyLines.map((line) => `<div>${escapeHtml(line)}</div>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(draft.type)} ${escapeHtml(draft.reference)}</title><style>body{font-family:Georgia,serif;color:#111;margin:42px}header{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:18px}.brand{font-size:23px;font-weight:bold}.meta{text-align:right}h1{font-size:28px;margin:34px 0 8px}section{margin:22px 0}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:10px;border-bottom:1px solid #ccc}th{font-size:11px;text-transform:uppercase}.total{text-align:right;font-size:20px;font-weight:bold;margin-top:18px}.notes{white-space:pre-wrap;margin-top:28px}.signature{margin-top:90px;display:flex;justify-content:space-between}@media print{body{margin:18mm}}</style></head><body><header><div><div class="brand">LAMRA LUX</div>${companyMarkup}</div><div class="meta"><div>${escapeHtml(draft.reference)}</div><div>${escapeHtml(draft.date)}</div></div></header><h1>${escapeHtml(draft.type)}</h1><section><strong>${escapeHtml(draft.customer)}</strong><div>${escapeHtml(draft.email)}</div><div>${escapeHtml(draft.phone)}</div><div>${escapeHtml(draft.address)}</div></section><table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${itemRows}</tbody></table><div class="total">Total: ${escapeHtml(format(total))}</div>${draft.notes ? `<div class="notes">${escapeHtml(draft.notes)}</div>` : ""}<div class="signature"><span>Authorized signature</span><span>Customer signature</span></div><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),300));</script></body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />{bo("Documents & invoices")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>{bo("Document type")}</Label><select className={selectCls} value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}>{bo(PAPER_TYPES.map((type) => <option key={type}>{bo(type)}</option>))}</select></div>
          <div className="space-y-1"><Label>{bo("Prefill from an order")}</Label><select className={selectCls} value={orderId} onChange={(event) => prefillOrder(event.target.value)}><option value="">{bo("Choose an order (optional)")}</option>{bo(orders.map((order) => <option key={order.id} value={order.id}>{bo(order.order_id)}{bo(" — ")}{bo(order.status)}</option>))}</select></div>
          <div className="space-y-1"><Label>{bo("Reference")}</Label><Input value={draft.reference} onChange={(event) => setDraft({ ...draft, reference: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Document date")}</Label><Input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Customer name")}</Label><Input value={draft.customer} onChange={(event) => setDraft({ ...draft, customer: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Customer email")}</Label><Input type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Customer phone")}</Label><Input value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Customer address")}</Label><Input value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} /></div>
          <div className="sm:col-span-2 space-y-2">
            <Label>{bo("Line items")}</Label>
            {bo(items.map((item, index) => <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_140px_auto]">
              <Input aria-label={bo("Item description")} placeholder={bo("Item description")} value={item.description} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, description: event.target.value } : row))} />
              <Input aria-label={bo("Quantity")} type="number" min="1" value={item.quantity} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, quantity: event.target.value } : row))} />
              <Input aria-label={bo("Unit price")} type="number" min="0" value={item.unitPrice} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, unitPrice: event.target.value } : row))} />
              <Button type="button" variant="ghost" size="icon" aria-label={bo("Remove line item")} disabled={items.length === 1} onClick={() => setItems(items.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>))}
            <div className="flex flex-wrap items-center justify-between gap-3"><Button type="button" variant="outline" size="sm" onClick={() => setItems([...items, { description: "", quantity: "1", unitPrice: "0" }])}><Plus className="mr-1 h-4 w-4" />{bo("Add line")}</Button><span className="font-semibold">{bo("Total: ")}{bo(format(total))}</span></div>
          </div>
          <div className="sm:col-span-2 space-y-1"><Label>{bo("Notes and terms")}</Label><Textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></div>
          <Button onClick={printPaper} className="sm:col-span-2"><Printer className="mr-2 h-4 w-4" />{bo("Print / save as PDF")}</Button>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">{bo("Company identity and legal details are taken from the Company section. Use the print dialog to print or save a PDF.")}</p>
    </div>
  );
};

/* ---------------- Salary register (shared with Expenses) ---------------- */
export const AdminSalariesPanel = ({ format }: { format: (n: number) => string }) => {
  const { toast } = useToast();
  const today = new Date();
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState({ employee: "", period: today.toLocaleString(undefined, { month: "long", year: "numeric" }), amount: "", method: "Bank transfer", paidOn: today.toISOString().slice(0, 10), notes: "" });
  const load = async () => {
    const { data, error } = await supabase.from("expenses" as any).select("*").eq("category", "Salaries").order("spent_on", { ascending: false });
    if (error) return toast({ title: bo("Could not load salary payments"), description: error.message, variant: "destructive" });
    setRows((data as any[]) ?? []);
  };
  useEffect(() => { void load(); }, []);
  const current = new Date();
  const amountFor = (predicate: (date: Date) => boolean) => rows.filter((row) => predicate(new Date(`${row.spent_on}T00:00:00`))).reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const monthTotal = amountFor((date) => date.getFullYear() === current.getFullYear() && date.getMonth() === current.getMonth());
  const yearTotal = amountFor((date) => date.getFullYear() === current.getFullYear());
  const allTotal = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const addPayment = async () => {
    if (!form.employee.trim() || !form.period.trim() || !form.amount || !form.paidOn) return toast({ title: bo("Employee, period, amount and date are required"), variant: "destructive" });
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) return toast({ title: bo("Amount must be greater than zero"), variant: "destructive" });
    const { data: auth } = await supabase.auth.getUser();
    const notes = [`Pay period: ${sanitizeText(form.period, 80)}`, `Payment method: ${form.method}`, sanitizeText(form.notes, 500)].filter(Boolean).join(" • ");
    const { error } = await supabase.from("expenses" as any).insert({
      category: "Salaries", label: `Salary — ${sanitizeText(form.employee, 120)}`, amount,
      spent_on: form.paidOn, notes, created_by: auth.user?.id ?? null,
    } as any);
    if (error) return toast({ title: bo("Could not record salary"), description: error.message, variant: "destructive" });
    await logAudit("salary.create", { entity: "expenses", details: { amount, employee: form.employee } });
    toast({ title: bo("Salary payment recorded") });
    setForm({ ...form, employee: "", amount: "", notes: "" });
    await load();
  };
  const Stat = ({ label, value }: { label: string; value: number }) => <Card><CardContent className="pt-5"><p className="text-xs uppercase tracking-wide text-muted-foreground">{bo(label)}</p><p className="mt-1 text-xl font-bold">{bo(format(value))}</p></CardContent></Card>;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3"><Stat label="Paid this month" value={monthTotal} /><Stat label="Paid this year" value={yearTotal} /><Stat label="Paid all time" value={allTotal} /></div>
      <Card>
        <CardHeader><CardTitle>{bo("Record a salary payment")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>{bo("Employee")}</Label><Input value={form.employee} onChange={(event) => setForm({ ...form, employee: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Pay period")}</Label><Input value={form.period} onChange={(event) => setForm({ ...form, period: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Amount")}</Label><Input type="number" min="0" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Payment method")}</Label><select className={selectCls} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>{bo(["Bank transfer", "Cash", "Check"].map((method) => <option key={method}>{bo(method)}</option>))}</select></div>
          <div className="space-y-1"><Label>{bo("Payment date")}</Label><Input type="date" value={form.paidOn} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} /></div>
          <div className="space-y-1"><Label>{bo("Internal notes")}</Label><Input value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></div>
          <Button onClick={addPayment} className="sm:col-span-2"><Plus className="mr-2 h-4 w-4" />{bo("Record salary")}</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{bo("Salary payments (from Expenses)")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {bo(rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 py-2 last:border-0">
            <div><p className="font-medium">{bo(row.label)}</p><p className="text-xs text-muted-foreground">{bo(row.spent_on)}{bo(row.notes ? ` • ${row.notes}` : "")}</p></div>
            <span className="font-semibold">{bo(format(Number(row.amount)))}</span>
          </div>))}
          {bo(rows.length === 0 && <p className="text-sm text-muted-foreground">{bo("No salary payments recorded.")}</p>)}
        </CardContent>
      </Card>
    </div>
  );
};
