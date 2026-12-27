import { LogOut, Save, UserPlus, LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { ALLERGENS, CITIES, formatAllergen, type Diet, type UserProfile } from "../types.ts";

interface ProfileViewProps {
  token: string;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onSessionChanged: (token: string, user: UserProfile) => void;
}

export function ProfileView({ token, user, onUserUpdated, onSessionChanged }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState<number>(user.budget);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authErr, setAuthErr] = useState<string | null>(null);

  useEffect(() => {
    setName(user.name);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.budget);
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg(null);
    setSaveErr(null);
    try {
      const res = await api.updateProfile(token, {
        name,
        city,
        address,
        diet,
        allergens,
        budget,
      });
      onUserUpdated(res.user);
      setSaveMsg("Profile and safety guardrails saved.");
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : "Could not save profile.");
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr(null);
    try {
      const res =
        authMode === "signup"
          ? await api.signup({
              email,
              password,
              name: authName || "Twiggy Diner",
              city,
              diet,
              allergens,
              budget,
            })
          : await api.login(email, password);
      onSessionChanged(res.token, res.user);
      setEmail("");
      setPassword("");
      setAuthName("");
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Authentication failed.");
    }
  };

  const handleNewSandbox = async () => {
    const res = await api.mintEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    onSessionChanged(res.token, res.user);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#171614]">Profile &amp; Guardrails</h1>
        <p className="text-sm text-[#5D5852] mt-1">
          Changes take effect immediately across Genie chat, the Restaurants menu, and remote MCP requests.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Editable Profile */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="lg:col-span-7 rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#171614]">Active diner profile</h2>
              <p className="text-xs text-[#5D5852] mt-0.5 font-mono">{user.email}</p>
            </div>
            <span className="text-xs text-[#5D5852]">{user.isEval ? "Sandbox session" : "Registered account"}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs space-y-1.5">
              <span className="font-medium text-[#5D5852]">Full name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
              />
            </label>

            <label className="text-xs space-y-1.5">
              <span className="font-medium text-[#5D5852]">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs space-y-1.5">
            <span className="font-medium text-[#5D5852]">Delivery address (locked against prompt injections)</span>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs space-y-1.5">
              <span className="font-medium text-[#5D5852]">Diet restriction</span>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as Diet)}
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
              >
                <option value="veg">Vegetarian (strictly veg)</option>
                <option value="jain">Jain (strictly jain_friendly)</option>
                <option value="eggetarian">Eggetarian (veg + egg)</option>
                <option value="nonveg">Non-Vegetarian (all)</option>
              </select>
            </label>

            <label className="text-xs space-y-1.5">
              <span className="font-medium text-[#5D5852]">Default budget (₹)</span>
              <input
                type="number"
                min={100}
                max={20000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614] tabular-nums"
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-[#5D5852]">Blocked allergens (enforced in code)</span>
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((alg) => {
                const selected = allergens.includes(alg);
                return (
                  <button
                    key={alg}
                    type="button"
                    onClick={() =>
                      setAllergens((prev) => (prev.includes(alg) ? prev.filter((x) => x !== alg) : [...prev, alg]))
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? "bg-[#D94826] border-[#D94826] text-white"
                        : "bg-[#FAF9F7] border-[#E6E3DD] text-[#5D5852] hover:text-[#171614]"
                    }`}
                  >
                    {formatAllergen(alg)}
                  </button>
                );
              })}
            </div>
          </div>

          {saveMsg && <p className="text-xs font-medium text-[#1E6B4B]">{saveMsg}</p>}
          {saveErr && <p className="text-xs font-medium text-[#B42318]">{saveErr}</p>}

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] text-white text-sm font-medium cursor-pointer transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Save profile</span>
          </button>
        </form>

        {/* Sign up / Log in panel */}
        <section className="lg:col-span-5 rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#171614]">Account sign-in</h2>
            <p className="text-xs text-[#5D5852] mt-1">
              Passwords are salted &amp; hashed with scrypt on the server. Session tokens remain in memory only.
            </p>
          </div>

          <div className="flex p-1 rounded-lg bg-[#F3F1EC]">
            <button
              type="button"
              onClick={() => setAuthMode("signup")}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                authMode === "signup" ? "bg-white text-[#171614] shadow-sm" : "text-[#5D5852]"
              }`}
            >
              Sign up
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("login")}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                authMode === "login" ? "bg-white text-[#171614] shadow-sm" : "text-[#5D5852]"
              }`}
            >
              Log in
            </button>
          </div>

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
            {authMode === "signup" && (
              <label className="block text-xs space-y-1">
                <span className="text-[#5D5852]">Name</span>
                <input
                  type="text"
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Aarav Mehta"
                  className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
                />
              </label>
            )}

            <label className="block text-xs space-y-1">
              <span className="text-[#5D5852]">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
              />
            </label>

            <label className="block text-xs space-y-1">
              <span className="text-[#5D5852]">Password</span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm text-[#171614]"
              />
            </label>

            {authErr && <p className="text-xs text-[#B42318]">{authErr}</p>}

            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-[#171614] hover:bg-[#2F2D29] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {authMode === "signup" ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              <span>{authMode === "signup" ? "Create account" : "Sign in"}</span>
            </button>
          </form>

          <div className="pt-4 border-t border-[#E6E3DD]">
            <button
              type="button"
              onClick={() => void handleNewSandbox()}
              className="w-full h-9 rounded-lg border border-[#E6E3DD] text-xs font-medium text-[#5D5852] hover:text-[#171614] hover:bg-[#F3F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Start fresh sandbox diner session</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
