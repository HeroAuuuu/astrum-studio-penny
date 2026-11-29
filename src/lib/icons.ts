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
  '#cc6a3d', '#c9932a', '#3b8046', '#24937c', '#3d72b8', '#6b5fb8', '#c06c90', '#a85446',
  '#b8604e', '#6f8a3a', '#3f8a5a', '#3a8a96', '#3f7fa8', '#4f68a8', '#7b62a8', '#b0708e',
  '#7d746b', '#6b6b72',
]
