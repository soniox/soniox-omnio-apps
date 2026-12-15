// Menu photos, bundled by Vite from apps/food-order/images.
const urls = import.meta.glob<string>("../images/*.png", { eager: true, query: "?url", import: "default" });

export const imageUrl = (file: string) => urls[`../images/${file}`] ?? "";
