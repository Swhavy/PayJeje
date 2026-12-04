import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/firebaseConfig";
import { toast } from "sonner";
import DashboardLayout from "@/components/DashboardLayout";
import { useAuth } from "@/components/AuthProvider";
import PaywakaReceiptView from "@/components/receipts/PaywakaReceiptView";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import PaywakaLoader from "@/components/ui/PaywakaLoader";

function buildVerifyFallbackPath(id, uid) {
  const base = `/verify/${encodeURIComponent(String(id || ""))}`;
  if (uid && uid !== "verify") {
    return `${base}?u=${encodeURIComponent(uid)}`;
  }
  return base;
}

/**
 * Full-page Responsive Receipt View for the authenticated owner/participant.
 * Unauthenticated visitors or non-owners scanning legacy `/Receipts/:id/:uid` QR links
 * are redirected automatically to the public anti-fraud verification page (`/verify/:id`).
 */
export default function Receipts() {
  const { id, uid } = useParams();
  const navigate = useNavigate();
  const { user, authReady } = useAuth();
  const [transaction, setTransaction] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady) return;

    if (!id) {
      setLoading(false);
      return;
    }

    // Unauthenticated visitor or non-owner scanning a legacy QR -> public verification page
    if (!user || (uid && uid !== "verify" && uid !== user.uid)) {
      navigate(buildVerifyFallbackPath(id, uid), { replace: true });
      return;
    }

    let active = true;
    async function fetchData() {
      try {
        let foundSnap = null;
        const ownerCol = collection(db, "users", user.uid, "Transactions");

        // 1. Direct doc ID lookup in owner's subcollection
        const directSnap = await getDoc(doc(ownerCol, id));
        if (directSnap.exists()) {
          foundSnap = directSnap;
        }

        // 2. Query fallback if Firestore doc ID differs from tx_ref / reference / requestId
        if (!foundSnap) {
          for (const field of ["tx_ref", "reference", "requestId"]) {
            const qSnap = await getDocs(
              query(ownerCol, where(field, "==", id), limit(1)),
            );
            if (!qSnap.empty && qSnap.docs[0]?.exists()) {
              foundSnap = qSnap.docs[0];
              break;
            }
          }
        }

        // 3. Top-level participant fallback (P2P recipients / admins)
        if (!foundSnap) {
          try {
            const upperSnap = await getDoc(doc(db, "Transactions", id));
            if (upperSnap.exists()) {
              foundSnap = upperSnap;
            }
          } catch {
            // Permission denied on non-existent or non-participant doc
          }
        }

        if (!foundSnap) {
          try {
            const lowerUpperSnap = await getDoc(doc(db, "transactions", id));
            if (lowerUpperSnap.exists()) {
              foundSnap = lowerUpperSnap;
            }
          } catch {
            // Permission denied on non-existent or non-participant doc
          }
        }

        if (!active) return;

        if (foundSnap) {
          setTransaction({ id: foundSnap.id, ...foundSnap.data() });
        } else {
          navigate(buildVerifyFallbackPath(id, uid), { replace: true });
        }
      } catch (err) {
        console.error("Error fetching receipt:", err);
        if (active) {
          toast.error("Failed to load receipt");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchData();

    return () => {
      active = false;
    };
  }, [authReady, user, id, uid, navigate]);

  return (
    <DashboardLayout>
      {loading ? (
        <div className="min-h-[65vh] flex items-center justify-center">
          <PaywakaLoader
            variant="inline"
            size="md"
            label="Loading PayWaka Official Receipt..."
          />
        </div>
      ) : !transaction ? (
        <div className="min-h-[65vh] flex flex-col items-center justify-center p-6 text-center">
          <h2 className="text-xl font-bold text-red-400">Receipt Not Found</h2>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm">
            We could not locate a transaction receipt matching reference #{id}.
          </p>
          <Button
            onClick={() => navigate("/dashboard")}
            className="mt-5 bg-muted hover:bg-muted/80 text-foreground text-xs rounded-xl"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" /> Back to Dashboard
          </Button>
        </div>
      ) : (
        <div className="py-1 sm:py-2">
          <PaywakaReceiptView
            transaction={transaction}
            mode="page"
            onBack={() => navigate(-1)}
          />
        </div>
      )}
    </DashboardLayout>
  );
}
