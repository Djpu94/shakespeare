// Juego de iconos que se pueden asignar. El nombre se guarda en el proyecto:
// no renombrar ni quitar entradas; una desconocida se dibuja con la de serie.

import {
  Anchor, BookOpen, Castle, Cat, CircleHelp, Compass, Crown, Drama, Eye, Feather, Flame, Flower2, Footprints, Gem,
  Ghost, Heart, Hourglass, House, KeyRound, Lamp, Landmark, Lightbulb, MapPin, Moon, Mountain, Music, PawPrint, Scale,
  ScrollText, Shapes, Shield, Ship, Skull, Snowflake, Star, Sun, Sword, Swords, TentTree, Trees, User, Users,
  WandSparkles, Waves, Wine, Zap, type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { mediaUrl } from "../media/mediaModel";
import type { IconTone, NodeIcon } from "../../types/backend";

interface IconOption {
  icon: LucideIcon;
  label: string;
  /** Otras palabras con las que buscarlo. */
  words: string;
}

const option = (icon: LucideIcon, label: string, words = ""): IconOption => ({ icon, label, words });

export const ICONS: Readonly<Record<string, IconOption>> = {
  user: option(User, "Persona", "personaje"),
  users: option(Users, "Grupo", "familia gente"),
  star: option(Star, "Estrella", "protagonista"),
  crown: option(Crown, "Corona", "rey reina poder"),
  swords: option(Swords, "Espadas", "duelo rival antagonista guerra"),
  sword: option(Sword, "Espada", "arma"),
  shield: option(Shield, "Escudo", "guardia defensa"),
  skull: option(Skull, "Calavera", "muerte villano"),
  ghost: option(Ghost, "Fantasma", "espíritu"),
  heart: option(Heart, "Corazón", "amor"),
  eye: option(Eye, "Ojo", "testigo secreto"),
  footprints: option(Footprints, "Huellas", "pasos episódico"),
  "paw-print": option(PawPrint, "Pata", "animal"),
  cat: option(Cat, "Gato", "animal"),
  "map-pin": option(MapPin, "Lugar", "mapa ubicación"),
  house: option(House, "Casa", "hogar"),
  castle: option(Castle, "Castillo", "reino"),
  landmark: option(Landmark, "Edificio", "organización templo banco"),
  "tent-tree": option(TentTree, "Campamento", "viaje"),
  mountain: option(Mountain, "Montaña", "paisaje"),
  trees: option(Trees, "Bosque", "árbol"),
  waves: option(Waves, "Olas", "mar río"),
  anchor: option(Anchor, "Ancla", "mar puerto"),
  ship: option(Ship, "Barco", "mar viaje"),
  compass: option(Compass, "Brújula", "viaje"),
  drama: option(Drama, "Máscaras", "teatro cultura"),
  music: option(Music, "Música", "canción"),
  wine: option(Wine, "Copa", "fiesta taberna"),
  "wand-sparkles": option(WandSparkles, "Varita", "magia"),
  flame: option(Flame, "Fuego", "magia"),
  zap: option(Zap, "Rayo", "energía tecnología"),
  snowflake: option(Snowflake, "Nieve", "frío hielo"),
  sun: option(Sun, "Sol", "día"),
  moon: option(Moon, "Luna", "noche"),
  lamp: option(Lamp, "Lámpara", "luz faro"),
  lightbulb: option(Lightbulb, "Idea", "bombilla"),
  hourglass: option(Hourglass, "Reloj de arena", "historia tiempo"),
  "scroll-text": option(ScrollText, "Pergamino", "documento ley"),
  "book-open": option(BookOpen, "Libro", "leer"),
  feather: option(Feather, "Pluma", "escribir"),
  "key-round": option(KeyRound, "Llave", "objeto secreto"),
  gem: option(Gem, "Joya", "objeto tesoro"),
  scale: option(Scale, "Balanza", "justicia ley"),
  "flower-2": option(Flower2, "Flor", "planta"),
  shapes: option(Shapes, "Formas", "otro"),
  "circle-help": option(CircleHelp, "Interrogación", "misterio duda"),
};

export const TONES: Readonly<Record<IconTone, { label: string; className: string }>> = {
  accent: { label: "Verde", className: "text-accent" },
  danger: { label: "Terracota", className: "text-danger" },
  plum: { label: "Ciruela", className: "text-plum" },
  warn: { label: "Ámbar", className: "text-warn-ink" },
  info: { label: "Azul", className: "text-info" },
  rose: { label: "Rosa", className: "text-rose" },
  neutral: { label: "Gris", className: "text-ink-muted" },
};

export function IconGlyph({ icon, className = "size-4" }: { icon: NodeIcon; className?: string }) {
  const [broken, setBroken] = useState<string>();
  if (icon.image && icon.image !== broken) {
    return (
      <img
        alt=""
        src={mediaUrl(icon.image, true)}
        data-icon-image={icon.image}
        draggable={false}
        onError={() => setBroken(icon.image)}
        className={`shrink-0 rounded-[4px] object-cover ${className}`}
      />
    );
  }
  const Icon = ICONS[icon.name]?.icon ?? Shapes;
  return (
    <Icon
      aria-hidden
      data-icon={icon.name}
      className={`shrink-0 ${TONES[icon.tone]?.className ?? ""} ${className}`}
      strokeWidth={1.75}
    />
  );
}
