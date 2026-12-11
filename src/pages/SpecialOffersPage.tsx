import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import ProductCard from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { products as staticProducts, type Product } from "@/data/products";
import { supabase } from "@/integrations/supabase/client";
import { useAutoTranslate } from "@/hooks/useAutoTranslate";
import { matchesSpecialOffer, useActiveSpecialOffers } from "@/lib/specialOffers";

const SpecialOffersPage = () => {
  const { offerId } = useParams<{ offerId?: string }>();
  const { t } = useTranslation();
  const { data: offers = [], isLoading } = useActiveSpecialOffers();
  const [dbProducts, setDbProducts] = useState<Product[]>([]);
  const selectedOffer = offers.find((offer) => offer.id === offerId) ?? null;
  const [offerTitle, offerDescription] = useAutoTranslate([selectedOffer?.title, selectedOffer?.description]);

  useEffect(() => {
    let active = true;
    supabase.from("products").select("*").order("created_at", { ascending: false }).then(({ data }) => {
      if (!active || !data) return;
      setDbProducts(data.map((row: any) => ({
        id: row.id,
        name: row.name,
        price: Number(row.price),
        image: row.image || "",
        images: row.image ? [row.image] : [],
        category: row.category || "",
        subcategory: row.subcategory || undefined,
        description: row.description || "",
        isNew: Boolean(row.is_new),
        isFeatured: Boolean(row.is_featured),
      })));
    });
    return () => { active = false; };
  }, []);

  const products = useMemo(() => {
    const seen = new Set<string>();
    return [...staticProducts, ...dbProducts].filter((product) => {
      if (seen.has(product.id)) return false;
      seen.add(product.id);
      return true;
    });
  }, [dbProducts]);

  const selectedProducts = selectedOffer
    ? products.filter((product) => matchesSpecialOffer(selectedOffer, product))
    : [];

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="pt-32 pb-20">
        <section className="border-b border-border bg-card">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            {selectedOffer ? (
              <div className="space-y-5">
                <Button asChild variant="ghost" className="-ml-3">
                  <Link to="/offers"><ArrowLeft className="mr-2 h-4 w-4" />{t("specialOffers.all")}</Link>
                </Button>
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
                  <div>
                    <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <Sparkles className="h-4 w-4" />{selectedOffer.occasion || t("specialOffers.title")}
                    </p>
                    <h1 className="font-display text-4xl text-foreground sm:text-5xl">{offerTitle || selectedOffer.title}</h1>
                    {selectedOffer.description && <p className="mt-3 max-w-2xl text-muted-foreground">{offerDescription || selectedOffer.description}</p>}
                  </div>
                  <div className="border-l-2 border-foreground pl-5 md:text-right md:border-l-0 md:border-r-2 md:pr-5">
                    <p className="text-4xl font-semibold">{Number(selectedOffer.discount_pct)}%</p>
                    <p className="text-sm uppercase tracking-wide text-muted-foreground">{t("specialOffers.off")}</p>
                  </div>
                </motion.div>
                {selectedOffer.ends_at && <p className="text-xs text-muted-foreground">{t("specialOffers.ends")} {new Date(selectedOffer.ends_at).toLocaleDateString()}</p>}
              </div>
            ) : (
              <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Sparkles className="h-4 w-4" />Lamra Lux</p>
                <h1 className="font-display text-4xl text-foreground sm:text-5xl">{t("specialOffers.title")}</h1>
                <p className="mt-3 max-w-2xl text-muted-foreground">{t("specialOffers.subtitle")}</p>
              </motion.div>
            )}
          </div>
        </section>

        {selectedOffer ? (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="mb-8 flex items-end justify-between gap-4">
              <div><p className="text-xs uppercase tracking-wider text-muted-foreground">{t("specialOffers.collection")}</p><h2 className="mt-1 font-display text-2xl">{selectedProducts.length} {t("specialOffers.products")}</h2></div>
              <Link to="/offers" className="inline-flex items-center gap-2 text-sm text-foreground hover:underline">{t("specialOffers.allOffers")}<ArrowRight className="h-4 w-4" /></Link>
            </div>
            {selectedProducts.length ? (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {selectedProducts.map((product) => <ProductCard key={product.id} {...product} specialOffer={selectedOffer} />)}
              </div>
            ) : (
              <p className="py-16 text-center text-muted-foreground">{t("specialOffers.noProducts")}</p>
            )}
          </section>
        ) : (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            {isLoading ? <p className="py-16 text-center text-muted-foreground">{t("specialOffers.loading")}</p> : offers.length ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {offers.map((offer, index) => (
                  <motion.div key={offer.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06 }} whileHover={{ y: -3 }}>
                    <Link to={`/offers/${offer.id}`} className="group flex h-full min-h-56 flex-col justify-between border border-border bg-card p-6 transition-colors hover:border-foreground">
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Sparkles className="h-4 w-4" />{offer.occasion || t("specialOffers.limitedOffer")}</span>
                          <span className="border border-foreground px-2 py-1 text-xs font-semibold">{Number(offer.discount_pct)}% {t("specialOffers.off")}</span>
                        </div>
                        <h2 className="mt-6 font-display text-2xl group-hover:underline">{offer.title}</h2>
                        {offer.description && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{offer.description}</p>}
                      </div>
                      <span className="mt-6 inline-flex items-center gap-2 text-sm font-medium">{t("specialOffers.explore")}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
                    </Link>
                  </motion.div>
                ))}
              </div>
            ) : (
              <div className="py-20 text-center"><Sparkles className="mx-auto mb-4 h-8 w-8 text-muted-foreground" /><p className="font-display text-2xl">{t("specialOffers.none")}</p></div>
            )}
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default SpecialOffersPage;