import { useState, type FormEvent } from "react";
import { ApiClientError } from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type { UserProfile } from "../types/library";
import { AlertIcon, EyeIcon, EyeOffIcon, ShieldIcon, UserIcon } from "./Icons";

interface AuthViewProps {
  onSuccess: (user: UserProfile) => void;
  onSwitchMode: () => void;
  onCancel: () => void;
}

export function LoginView({ onSuccess, onSwitchMode, onCancel }: AuthViewProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email.trim(), password);
      onSuccess(user);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to sign in."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="auth-container" aria-label="Sign in to NexusLib">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-icon-badge">
            <ShieldIcon className="icon-md" />
          </div>
          <h2>Sign in to NexusLib</h2>
          <p>
            Access QR code borrowing, active loans, and role-specific library dashboards.
          </p>
        </div>

        {error && (
          <div className="form-error-banner" role="alert">
            <AlertIcon className="icon-xs" /> <span>{error}</span>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="form-field">
            <span>Email Address *</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@university.edu"
            />
          </label>

          <label className="form-field">
            <span>Password *</span>
            <div className="password-input-wrap">
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOffIcon className="icon-sm" />
                ) : (
                  <EyeIcon className="icon-sm" />
                )}
              </button>
            </div>
          </label>

          <button type="submit" className="primary-btn auth-submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div className="auth-footer-links">
          <span>
            New student or faculty member?{" "}
            <button type="button" className="link-btn" onClick={onSwitchMode}>
              Create an account
            </button>
          </span>
          <button type="button" className="link-btn muted" onClick={onCancel}>
            Back to Book Discovery
          </button>
        </div>
      </div>
    </section>
  );
}

export function RegisterView({
  onSuccess,
  onSwitchMode,
  onCancel,
}: AuthViewProps) {
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"STUDENT" | "FACULTY">("STUDENT");
  const [memberId, setMemberId] = useState("");
  const [department, setDepartment] = useState("");
  const [designation, setDesignation] = useState("");
  const [researchInterestsText, setResearchInterestsText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedInterests = researchInterestsText
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s, idx, arr) => s.length >= 2 && arr.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === idx)
    .slice(0, 20);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await register({
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        ...(memberId.trim() ? { memberId: memberId.trim() } : {}),
        ...(department.trim() ? { department: department.trim() } : {}),
        ...(role === "FACULTY" && designation.trim()
          ? { designation: designation.trim() }
          : {}),
        ...(role === "FACULTY" && parsedInterests.length > 0
          ? { researchInterests: parsedInterests }
          : {}),
      });
      onSuccess(user);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Registration failed."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="auth-container" aria-label="Register for NexusLib">
      <div className="auth-card auth-card-wide">
        <div className="auth-header">
          <div className="auth-icon-badge">
            <UserIcon className="icon-md" />
          </div>
          <h2>Create a Library Account</h2>
          <p>
            Register as a Student or Faculty member. Librarian/Admin accounts are provisioned securely by library administration.
          </p>
        </div>

        {error && (
          <div className="form-error-banner" role="alert">
            <AlertIcon className="icon-xs" /> <span>{error}</span>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label className="form-field span-2">
              <span>Full Name *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Verma"
              />
            </label>

            <label className="form-field">
              <span>Email Address *</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="priya@university.edu"
              />
            </label>

            <label className="form-field">
              <span>Account Role *</span>
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "STUDENT" | "FACULTY")
                }
              >
                <option value="STUDENT">Student</option>
                <option value="FACULTY">Faculty</option>
              </select>
            </label>

            <label className="form-field">
              <span>{role === "FACULTY" ? "Faculty ID" : "Student ID"}</span>
              <input
                type="text"
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                placeholder={role === "FACULTY" ? "FAC-2026-042" : "STU-2026-205"}
              />
            </label>

            <label className="form-field">
              <span>Department</span>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Computer Science"
              />
            </label>

            {role === "FACULTY" && (
              <>
                <label className="form-field span-2">
                  <span>Designation (Optional)</span>
                  <input
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder="e.g. Associate Professor, Assistant Professor"
                  />
                </label>

                <label className="form-field span-2">
                  <span>Research Interests / Areas of Expertise (comma-separated)</span>
                  <input
                    type="text"
                    value={researchInterestsText}
                    onChange={(e) => setResearchInterestsText(e.target.value)}
                    placeholder="e.g. Artificial Intelligence, Machine Learning, Computer Vision, Cybersecurity, Data Science, Cloud Computing"
                  />
                  {parsedInterests.length > 0 && (
                    <div className="rc-tag-preview">
                      {parsedInterests.map((tag) => (
                        <span key={tag} className="badge badge-category">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </label>
              </>
            )}

            <label className="form-field span-2">
              <span>Password (minimum 8 characters) *</span>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
              />
            </label>
          </div>

          <button type="submit" className="primary-btn auth-submit" disabled={loading}>
            {loading ? "Creating account..." : "Register Account"}
          </button>
        </form>

        <div className="auth-footer-links">
          <span>
            Already registered?{" "}
            <button type="button" className="link-btn" onClick={onSwitchMode}>
              Sign in here
            </button>
          </span>
          <button type="button" className="link-btn muted" onClick={onCancel}>
            Back to Book Discovery
          </button>
        </div>
      </div>
    </section>
  );
}
