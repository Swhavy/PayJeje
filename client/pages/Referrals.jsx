import { useEffect, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Users,
  Copy,
  Share2,
  Mail,
  MessageCircle,
  Gift,
  Star,
  Activity,
  CheckCircle,
  Clock,
  Sparkles,
  Gem,
  Rocket,
} from "lucide-react";
import { toast } from "sonner";
import { useSelector } from "react-redux";
import referralsSnapshot from "@/components/referralsSnapshot";
import { ReceiptStatusPill } from "@/components/receipts/ReceiptParts";
import { formatPoints } from "@/lib/format";
import { REFERRAL_REWARD_POINTS } from "@/lib/rewardsConfig";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

export default function ReferralsPage() {
  const reflink = useSelector((state) => state.user.user);
  const [activeRefs, setActiveRefs] = useState(new Set());
  const [refs, setRefs] = useState(null);
  const { activeRefIds, referrals } = referralsSnapshot();
  const ReferralLink = reflink?.referralCode ? reflink.referralCode : "";
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://paywakaapp.com";
  const referralLink = ReferralLink
    ? `${origin}/auth/register/${ReferralLink}`
    : `${origin}/auth/register`;
  const [emailInvite, setEmailInvite] = useState("");

  useEffect(() => {
    setActiveRefs(new Set(activeRefIds));
    setRefs(referrals);
  }, [activeRefIds, referrals]);

  const totalReferralCount = refs ? refs.length : 0;
  const rewardedRefs = refs
    ? refs.filter((r) => r.status === "rewarded" || (!r.status && Number(r.points || 0) > 0))
    : [];
  const pendingRefs = refs
    ? refs.filter((r) => r.status === "pending_first_bill")
    : [];
  const referralStats = {
    totalReferrals: totalReferralCount,
    activeReferrals: activeRefs ? activeRefs.size : 0,
    totalEarnedPoints: rewardedRefs.reduce(
      (sum, r) => sum + Number(r.points || REFERRAL_REWARD_POINTS),
      0,
    ),
    pendingPoints: pendingRefs.length * REFERRAL_REWARD_POINTS,
  };

  const copyReferralLink = async () => {
    const { ok } = await copyToClipboard(referralLink);
    if (ok) {
      toast.success("Referral link copied to clipboard!");
    } else {
      toast.error("Unable to copy referral link");
    }
  };

  const shareViaEmail = () => {
    const subject = "Join PayWaka and Earn Points!";
    const body = `Hi there!\n\nI've been using PayWaka to pay bills, earn cashback, and collect rewards.\n\nJoin with my referral link so I earn ${REFERRAL_REWARD_POINTS} PayWaka points once you pay your first ₦1,000+ bill, and get started right away: ${referralLink}`;
    window.open(
      `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
        body,
      )}`,
    );
  };

  const shareViaWhatsApp = () => {
    const message = `Join me on PayWaka! Pay bills, earn cashback, and collect rewards. Sign up with my link: ${referralLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`);
  };

  const sendEmailInvite = () => {
    if (!emailInvite) {
      toast.error("Please enter an email address");
      return;
    }
    // Handle email invite logic here
    console.log("Sending invite to:", emailInvite);
    toast.success(`Invitation sent to ${emailInvite}!`);
    setEmailInvite("");
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        {/* Unified Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="pw-page-title">Referral Program</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Earn {REFERRAL_REWARD_POINTS} PayWaka points when a friend joins with your link and completes a ₦1,000+ bill payment.
            </p>
          </div>
          <span className="pw-chip-brand w-fit">
            {refs?.length >= 30 ? (
              <>
                <Gem className="h-3.5 w-3.5" />
                <span>Referral Pro</span>
              </>
            ) : refs?.length >= 15 ? (
              <>
                <Rocket className="h-3.5 w-3.5" />
                <span>Referral Star</span>
              </>
            ) : refs?.length >= 1 ? (
              <>
                <Activity className="h-3.5 w-3.5" />
                <span>Active Referrer</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 text-warning" />
                <span>Ready to Grow</span>
              </>
            )}
          </span>
        </div>

        {/* Stats Cards (explicit top padding overrides CardContent sm:pt-0) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card>
            <CardContent className="p-4 pt-4 sm:p-5 sm:pt-5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <p className="pw-label">Referrals</p>
                <p className="pw-num text-xl sm:text-2xl font-extrabold text-foreground">
                  {referralStats.totalReferrals}
                </p>
              </div>
              <div className="pw-tile-neutral h-10 w-10 shrink-0">
                <Users className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 pt-4 sm:p-5 sm:pt-5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <p className="pw-label">Active</p>
                <p className="pw-num text-xl sm:text-2xl font-extrabold text-foreground">
                  {referralStats.activeReferrals}
                </p>
              </div>
              <div className="pw-tile h-10 w-10 shrink-0">
                <CheckCircle className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 pt-4 sm:p-5 sm:pt-5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <p className="pw-label">Earned</p>
                <p className="pw-num text-xl sm:text-2xl font-extrabold text-brand-400 truncate">
                  {formatPoints(referralStats.totalEarnedPoints)}
                </p>
              </div>
              <div className="pw-tile-gold h-10 w-10 shrink-0">
                <Star className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 pt-4 sm:p-5 sm:pt-5 flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <p className="pw-label">Pending</p>
                <p className="pw-num text-xl sm:text-2xl font-extrabold text-foreground truncate">
                  {formatPoints(referralStats.pendingPoints)}
                </p>
              </div>
              <div className="pw-tile-neutral h-10 w-10 shrink-0">
                <Clock className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Main Content */}
        <Tabs defaultValue="invite" className="space-y-6">
          <TabsList className="pw-segmented grid w-full max-w-md grid-cols-2 h-auto">
            <TabsTrigger
              value="invite"
              className="min-h-10 rounded-pill text-sm font-semibold data-[state=active]:bg-brand-tint data-[state=active]:text-brand-400 data-[state=active]:shadow-sm"
            >
              Invite Friends
            </TabsTrigger>
            <TabsTrigger
              value="history"
              className="min-h-10 rounded-pill text-sm font-semibold data-[state=active]:bg-brand-tint data-[state=active]:text-brand-400 data-[state=active]:shadow-sm"
            >
              My Referrals
            </TabsTrigger>
          </TabsList>

          {/* Invite Tab */}
          <TabsContent value="invite" className="space-y-5 mt-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Referral Link Hero */}
              <div className="pw-glass-hero p-4 sm:p-5 space-y-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-card-title text-foreground">
                    <Share2 className="h-4.5 w-4.5 text-brand-400" />
                    <span>Your Referral Link</span>
                  </div>
                  <p className="text-caption text-muted-foreground">
                    Share this link with friends to earn rewards together
                  </p>
                </div>

                <div className="flex gap-2">
                  <Input
                    value={referralLink}
                    readOnly
                    aria-label="Referral link"
                    className="pw-code text-xs h-10"
                  />
                  <Button
                    type="button"
                    onClick={copyReferralLink}
                    aria-label="Copy referral link"
                    className="shrink-0 h-10"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Button
                    type="button"
                    onClick={shareViaEmail}
                    variant="outline"
                  >
                    <Mail className="h-4 w-4" />
                    <span>Share via Email</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={shareViaWhatsApp}
                    variant="outline"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>Share on WhatsApp</span>
                  </Button>
                </div>
              </div>

              {/* Email Invite */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Mail className="h-5 w-5 text-brand-400" />
                    <span>Send Email Invite</span>
                  </CardTitle>
                  <CardDescription>
                    Invite friends directly via email
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="email" className="pw-label block">
                      Friend&apos;s Email Address
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="friend@example.com"
                      value={emailInvite}
                      onChange={(e) => setEmailInvite(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    onClick={sendEmailInvite}
                    className="w-full"
                  >
                    <Mail className="h-4 w-4" />
                    <span>Send Invitation</span>
                  </Button>
                </CardContent>
              </Card>
            </div>

            {/* How It Works */}
            <Card>
              <CardHeader>
                <CardTitle>How Referrals Work</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div className="pw-panel p-4 text-center space-y-2.5">
                    <div className="pw-tile h-12 w-12 mx-auto">
                      <Share2 className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      1. Share Your Link
                    </h3>
                    <p className="text-caption text-muted-foreground">
                      Share your unique referral link with friends and family
                    </p>
                  </div>
                  <div className="pw-panel p-4 text-center space-y-2.5">
                    <div className="pw-tile-neutral h-12 w-12 mx-auto">
                      <Users className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      2. Friends Join
                    </h3>
                    <p className="text-caption text-muted-foreground">
                      Your friends sign up using your referral link
                    </p>
                  </div>
                  <div className="pw-panel p-4 text-center space-y-2.5">
                    <div className="pw-tile-gold h-12 w-12 mx-auto">
                      <Gift className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      3. Earn Rewards
                    </h3>
                    <p className="text-caption text-muted-foreground">
                      You earn {REFERRAL_REWARD_POINTS} PayWaka points when your friend completes a bill of ₦1,000+
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* History Tab */}
          <TabsContent value="history" className="space-y-6 mt-0">
            <Card>
              <CardHeader>
                <CardTitle>My Referrals</CardTitle>
                <CardDescription>
                  Track your referred friends and earnings
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {refs && refs.length > 0 ? (
                  refs.map((referral) => {
                    const isRewarded =
                      referral.status === "rewarded" ||
                      (!referral.status && Number(referral.points || 0) > 0);
                    const isRefActive = activeRefs.has(referral.id);
                    const displayPts = isRewarded
                      ? Number(referral.points || REFERRAL_REWARD_POINTS)
                      : 0;
                    return (
                      <div
                        key={referral.id}
                        className="pw-panel flex items-center justify-between gap-3 p-3.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-10 w-10 rounded-pill border border-border bg-brand-tint overflow-hidden flex items-center justify-center shrink-0">
                            {referral?.dp ? (
                              <img
                                src={referral?.dp}
                                alt={referral?.name || "Referral"}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-xs font-extrabold text-brand-400">
                                {(referral?.name || "PW").slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-foreground truncate">
                              {referral?.name || "PayWaka Member"}
                            </h4>
                            <p className="text-caption text-muted-foreground truncate">
                              {referral?.email}
                            </p>
                            {referral?.referredOn?.toDate && (
                              <p className="text-[11px] text-muted-foreground">
                                Joined: {referral.referredOn.toDate().toLocaleDateString()}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="pw-num text-sm font-extrabold text-brand-400">
                            {isRewarded ? `+${displayPts} pts` : `Pending ₦1k bill`}
                          </p>
                          <ReceiptStatusPill
                            status={isRewarded ? "success" : isRefActive ? "info" : "pending"}
                            label={isRewarded ? "REWARDED" : "PENDING"}
                            className="text-[9px] px-2 py-0.5"
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-caption text-muted-foreground text-center py-6">
                    No referrals yet. Share your link to start earning rewards.
                  </p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}
