import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { signIn, signUp, LocalAuthError } from "@/lib/local-auth";
import HeroMoleculeAnimation from "@/components/HeroMoleculeAnimation";
import { motion, AnimatePresence } from "motion/react";

const searchSchema = z.object({ mode: z.enum(["signin", "signup"]).catch("signin") });

export const Route = createFileRoute("/auth")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Đăng nhập — ChemisARtry" },
      { name: "description", content: "Đăng nhập để lưu tiến độ học tập và thành tích của bạn." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { mode: initialMode } = Route.useSearch();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  // Sync mode if URL changes
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  // Redirect if already logged in
  useEffect(() => {
    if (!loading && user) {
      navigate({ to: "/dashboard", replace: true });
    }
  }, [user, loading, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        // Đăng ký tạm tắt khi không dùng Supabase. Hướng dẫn user đăng nhập.
        signUp(email, password);
      } else {
        signIn(email, password);
        toast.success("Chào mừng trở lại!");
        navigate({ to: "/dashboard" });
      }
    } catch (err) {
      const msg =
        err instanceof LocalAuthError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Xác thực thất bại";
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  if (user) return null;

  return (
    <div className="dark h-[100dvh] overflow-y-auto no-scrollbar bg-background text-foreground flex">
      {/* Left Column: Visual/Marketing (Hidden on mobile) */}
      <div className="hidden lg:flex flex-1 relative bg-gradient-to-br from-background via-background to-primary/10 items-center justify-center p-12 overflow-hidden">
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.03] mix-blend-overlay -z-10" />

        <div className="relative z-10 w-full max-w-lg">
          <div className="w-full flex flex-col items-center justify-center text-center">
            <div className="relative w-full aspect-square max-w-[440px] mb-8 group">
              <div className="absolute inset-0 bg-gradient-to-tr from-primary/20 via-transparent to-primary/20 blur-3xl opacity-40 rounded-full mix-blend-screen pointer-events-none" />
              <HeroMoleculeAnimation autoRotate={true} className="w-full h-full z-10" />
              <div className="absolute bottom-0 left-0 right-0 flex justify-center pointer-events-none opacity-50 group-hover:opacity-100 transition-opacity duration-500 z-20">
                <span className="px-4 py-1.5 rounded-full bg-background/60 backdrop-blur-md text-xs font-medium border border-border/50 flex items-center gap-2 shadow-lg text-foreground">
                  <span className="size-2 rounded-full bg-primary animate-pulse" />
                  Kéo thả để xoay
                </span>
              </div>
            </div>

            <h2 className="text-2xl font-display font-bold text-foreground mb-2 text-balance">
              Học để hiểu, không chỉ học thuộc
            </h2>
            <p className="text-muted-foreground text-base text-pretty max-w-sm mx-auto">
              Tương tác trực tiếp với hàng ngàn phân tử 3D.
            </p>
          </div>
        </div>
      </div>

      {/* Right Column: Form */}
      <div className="w-full lg:w-[500px] flex flex-col justify-center px-8 sm:px-12 py-12 relative">
        <Link
          to="/"
          className="absolute top-8 left-8 text-sm font-medium text-muted-foreground hover:text-primary flex items-center gap-2 transition-colors"
        >
          ← Quay lại trang chủ
        </Link>

        <div className="mx-auto w-full max-w-sm mt-8 relative">
          {loading ? (
            <div className="flex justify-center items-center py-24">
              <div className="size-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={mode}
                initial={{ opacity: 0, x: mode === "signin" ? -20 : 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: mode === "signin" ? 20 : -20 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
              >
                <div className="mb-8 text-center">
                  <h1 className="text-3xl font-display font-bold">
                    {mode === "signin" ? "Đăng nhập" : "Tạo tài khoản"}
                  </h1>
                  <p className="text-muted-foreground text-sm mt-2">
                    {mode === "signin"
                      ? "Chào mừng trở lại! Vui lòng điền thông tin của bạn."
                      : "Đăng ký tạm tắt — sử dụng tài khoản đã được cấp để đăng nhập."}
                  </p>
                </div>

                {/* Demo account hint (only shown for sign-in) */}
                {mode === "signin" && (
                  <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground">
                    <div className="font-bold text-foreground mb-1">Tài khoản dùng thử</div>
                    <div className="font-mono">manhnv1@hblab.vn</div>
                    <div className="text-[11px] mt-0.5">
                      Bấm vào ô email/mật khẩu để điền nhanh.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail("manhnv1@hblab.vn");
                        setPassword("Nv.manhk68uet");
                      }}
                      className="mt-2 text-[11px] font-bold text-primary hover:underline"
                    >
                      Điền tài khoản demo →
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="name@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="rounded-xl"
                      disabled={busy}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Mật khẩu</Label>
                    <Input
                      id="password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="rounded-xl"
                      minLength={6}
                      disabled={busy}
                    />
                  </div>

                  <Button
                    type="submit"
                    className="w-full rounded-xl h-11 bg-gradient-primary mt-2"
                    disabled={busy}
                  >
                    {busy ? "Đang xử lý..." : mode === "signin" ? "Đăng nhập" : "Đăng ký"}
                  </Button>
                </form>

                <div className="mt-8 text-center text-sm">
                  {mode === "signin" ? (
                    <span className="text-muted-foreground">
                      Chưa có tài khoản?{" "}
                      <Link
                        to="/auth"
                        search={{ mode: "signup" }}
                        className="text-primary hover:underline font-medium"
                      >
                        Đăng ký ngay
                      </Link>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      Đã có tài khoản?{" "}
                      <Link
                        to="/auth"
                        search={{ mode: "signin" }}
                        className="text-primary hover:underline font-medium"
                      >
                        Đăng nhập
                      </Link>
                    </span>
                  )}
                  <div className="mt-4">
                    <Link
                      to="/lab/sim"
                      className="text-muted-foreground hover:text-primary transition-colors underline underline-offset-4"
                    >
                      Tiếp tục không cần đăng nhập
                    </Link>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}
