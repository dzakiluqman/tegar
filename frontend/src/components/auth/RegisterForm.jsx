import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function RegisterForm() {
  const { signUp, navigateTo } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim() || !email.trim() || !password) {
      setErrorMsg('Please fill in all fields.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setIsLoading(true);

    const { error } = await signUp({
      fullName,
      email,
      password,
    });

    if (error) {
      setErrorMsg(error.message || 'Failed to create account.');
      setIsLoading(false);
    }
    // On success, AuthContext immediately signs the user in and redirects to /dashboard
  };

  return (
    <div className="w-full font-['Poppins']">
      {/* Centered Heading & Subtitle */}
      <div className="text-center mb-8">
        <h1 className="text-[28px] sm:text-[32px] font-bold text-black tracking-tight">
          Register
        </h1>
        <p className="text-xs sm:text-[13px] text-zinc-500 mt-1">
          Enter your details to create an account.
        </p>
      </div>

      {/* Clean Error Message */}
      {errorMsg && (
        <div className="mb-4 text-xs text-rose-600 bg-rose-50 border border-rose-200 py-2 px-3.5 rounded-xl text-center">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Full Name Field */}
        <div>
          <label
            htmlFor="register-fullname"
            className="block text-xs font-semibold text-zinc-900 mb-1.5 ml-1"
          >
            Full Name
          </label>
          <input
            id="register-fullname"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="John Doe"
            required
            className="w-full px-5 py-3 rounded-full text-xs sm:text-sm bg-[#ECECF0] text-zinc-900 placeholder-zinc-400 outline-none transition-all focus:bg-[#E4E4E9] focus:ring-1 focus:ring-[#9764E9]"
          />
        </div>

        {/* Email Field */}
        <div>
          <label
            htmlFor="register-email"
            className="block text-xs font-semibold text-zinc-900 mb-1.5 ml-1"
          >
            Email
          </label>
          <input
            id="register-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@gmail.com"
            required
            className="w-full px-5 py-3 rounded-full text-xs sm:text-sm bg-[#ECECF0] text-zinc-900 placeholder-zinc-400 outline-none transition-all focus:bg-[#E4E4E9] focus:ring-1 focus:ring-[#9764E9]"
          />
        </div>

        {/* Password Field */}
        <div>
          <label
            htmlFor="register-password"
            className="block text-xs font-semibold text-zinc-900 mb-1.5 ml-1"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="register-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="password"
              required
              className="w-full pl-5 pr-11 py-3 rounded-full text-xs sm:text-sm bg-[#ECECF0] text-zinc-900 placeholder-zinc-400 outline-none transition-all focus:bg-[#E4E4E9] focus:ring-1 focus:ring-[#9764E9]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 transition-colors p-0.5"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4 text-zinc-500" />
              ) : (
                <Eye className="w-4 h-4 text-zinc-400" />
              )}
            </button>
          </div>
        </div>

        {/* Primary CTA Button */}
        <div className="pt-3">
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 px-6 rounded-full font-semibold text-white text-sm sm:text-base shadow-md transition-opacity hover:opacity-95 active:scale-[0.99] disabled:opacity-70"
            style={{
              background: 'linear-gradient(90deg, #28293F 0%, #9764E9 100%)',
            }}
          >
            {isLoading ? 'Creating Account...' : 'Register'}
          </button>
        </div>

        {/* Bottom Switch Link */}
        <div className="text-center pt-2 text-[11px] sm:text-xs text-zinc-700">
          <span>Already have an account? </span>
          <button
            type="button"
            onClick={() => navigateTo('login')}
            className="font-bold text-zinc-900 hover:text-[#9764E9] transition-colors"
          >
            Login
          </button>
        </div>
      </form>
    </div>
  );
}
