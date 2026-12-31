import Link from "next/link";
import AuthForm from "@/components/AuthForm";
import { signupOpen } from "@/lib/auth";

export default function SignupPage() {
  if (!signupOpen()) {
    return (
      <div className="mx-auto max-w-sm space-y-4 pt-8">
        <h1 className="text-2xl font-semibold">Signup is closed</h1>
        <p className="text-sm text-muted">New accounts are by invitation only for now.</p>
        <p className="text-sm text-muted">
          Already have an account? <Link href="/login" className="underline">Sign in</Link>
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-8">
      <h1 className="text-2xl font-semibold">Create your account</h1>
      <p className="text-sm text-muted">Each account can hold several libraries and a wishlist.</p>
      <AuthForm mode="signup" />
    </div>
  );
}
