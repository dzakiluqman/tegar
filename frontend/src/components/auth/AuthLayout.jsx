import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import LoginForm from './LoginForm';
import RegisterForm from './RegisterForm';
import AuthBanner from './AuthBanner';

export default function AuthLayout() {
  const { currentView, navigateTo } = useAuth();
  const [logoError, setLogoError] = useState(false);

  const isLogin = currentView === 'login';

  return (
    <div className="min-h-screen w-full bg-white text-zinc-900 flex flex-col font-['Poppins'] relative">
      {/* Top Left Brand Logo (Strictly as positioned in Login page tegar.jpg) */}
      <div className="absolute top-8 left-8 sm:top-10 sm:left-12 z-20">
        <button
          onClick={() => navigateTo('login')}
          className="w-12 h-12 rounded-full overflow-hidden shadow-md flex items-center justify-center bg-gradient-to-br from-[#28293F] to-[#9764E9] focus:outline-none transition-transform hover:scale-105"
        >
          {!logoError ? (
            <img
              src="/assets/logo-tegar.webp"
              alt="TEGAR Logo"
              width="48"
              height="48"
              decoding="async"
              onError={() => setLogoError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-white font-bold text-lg font-mono">T</span>
          )}
        </button>
      </div>

      {/* Main Split-Screen Container */}
      <div className="flex-1 w-full min-h-screen grid grid-cols-1 lg:grid-cols-2">
        {/* Left Side: Clean Centered Form */}
        <div className="flex flex-col items-center justify-center px-6 sm:px-12 lg:px-16 py-20 lg:py-12">
          <div className="w-full max-w-[360px]">
            {isLogin ? <LoginForm /> : <RegisterForm />}
          </div>
        </div>

        {/* Right Side: Rounded Thematic Visual Banner Card */}
        <div className="hidden lg:flex items-center justify-center p-6 lg:p-8 xl:p-10">
          <div className="w-full h-full max-w-[620px] max-h-[860px]">
            <AuthBanner />
          </div>
        </div>
      </div>
    </div>
  );
}
