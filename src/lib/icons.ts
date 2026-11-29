import {
  Utensils, UtensilsCrossed, Coffee, CupSoda, Bike, Bus, TrainFront, Car, Plane, BookOpen, GraduationCap,
  ShoppingBag, ShoppingCart, Gamepad2, Clapperboard, Music, Users, Beer, Home, Bed, Smartphone, Wifi, Shirt,
  Sparkles, HeartPulse, Pill, Dumbbell, Gift, Package, Scissors, Cat, Dog, Baby, Wallet, Banknote, CreditCard,
  Landmark, PiggyBank, TrendingUp, HandCoins, Briefcase, Award, RotateCcw, Coins, Receipt, Zap, Droplets,
  Palette, Camera, Ticket, Tv, Headphones, Laptop, Printer, Pizza, Apple, IceCreamCone, Sandwich, CakeSlice,
  Soup, MapPin, Tent, School, Pen, Star, Heart, Leaf, Gem, Store, Fuel, Bath, Sofa, Plug, Tag, Rocket,
  Trophy, Flag, Target, Smile, PartyPopper, Repeat, Cloud, Brain, Lightbulb, Flame, ArrowRightLeft,
  type LucideIcon,
} from 'lucide-react'

export const ICONS: Record<string, LucideIcon> = {
  Utensils, UtensilsCrossed, Coffee, CupSoda, Pizza, Sandwich, Soup, CakeSlice, IceCreamCone, Apple,
  Bike, Bus, TrainFront, Car, Plane, Fuel, MapPin, Tent,
  BookOpen, GraduationCap, School, Pen, Printer, Laptop, Brain, Lightbulb,
  ShoppingBag, ShoppingCart, Store, Package, Shirt, Gem, Sparkles, Scissors,
  Gamepad2, Clapperboard, Music, Headphones, Tv, Ticket, Camera, Palette, PartyPopper,
  Users, Beer, Heart, Smile, Gift,
  Home, Bed, Sofa, Bath, Plug, Zap, Droplets, Flame, Smartphone, Wifi, Cloud,
  HeartPulse, Pill, Dumbbell, Leaf,
  Cat, Dog, Baby,
  Wallet, Banknote, CreditCard, Landmark, PiggyBank, TrendingUp, HandCoins, Briefcase, Award, RotateCcw, Coins,
  Receipt, Tag, Star, Rocket, Trophy, Flag, Target, Repeat, ArrowRightLeft,
}

export const ICON_NAMES = Object.keys(ICONS)

export function getIcon(name?: string): LucideIcon {
  return (name && ICONS[name]) || Tag
}

export const PALETTE = [
  '#f97316', '#ef4444', '#ec4899', '#d946ef', '#a855f7', '#8b5cf6', '#6366f1', '#3b82f6',
  '#0ea5e9', '#06b6d4', '#14b8a6', '#10b981', '#22c55e', '#84cc16', '#eab308', '#f59e0b',
  '#78716c', '#64748b',
]
