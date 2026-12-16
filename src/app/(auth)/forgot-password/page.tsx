import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { ForgotPasswordForm } from "./forgot-form";

export const metadata = { title: "Reset password — WasMan" };

export default function ForgotPasswordPage() {
  return (
    <Card>
      <CardContent className="p-6 sm:p-8">
        <h1 className="text-xl font-semibold text-slate-900">Reset your WasMan password</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter the email address on your WasMan account and we will send you a reset link.
        </p>
        <div className="mt-6">
          <ForgotPasswordForm />
        </div>
        <p className="mt-6 text-sm text-slate-500">
          <Link href="/login" className="text-brand-600 hover:underline">
            Back to sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
