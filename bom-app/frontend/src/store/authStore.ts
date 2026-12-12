import { create } from 'zustand'
import {
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { api } from '@/lib/api'
import type { UserProfile } from '@/types'

interface AuthState {
  firebaseUser: User | null
  profile: UserProfile | null
  loading: boolean
  initialized: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  loadProfile: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  firebaseUser: null,
  profile: null,
  loading: false,
  initialized: false,

  signIn: async (email, password) => {
    set({ loading: true })
    try {
      await signInWithEmailAndPassword(auth, email, password)
      await get().loadProfile()
    } finally {
      set({ loading: false })
    }
  },

  signOut: async () => {
    await firebaseSignOut(auth)
    set({ firebaseUser: null, profile: null })
  },

  loadProfile: async () => {
    try {
      const res = await api.get<UserProfile>('/auth/me')
      set({ profile: res.data })
    } catch {
      set({ profile: null })
    }
  },
}))

// Initialize auth listener once
export function initAuthListener() {
  onAuthStateChanged(auth, async (user) => {
    useAuthStore.setState({ firebaseUser: user, initialized: true })
    if (user) {
      await useAuthStore.getState().loadProfile()
    } else {
      useAuthStore.setState({ profile: null })
    }
  })
}
