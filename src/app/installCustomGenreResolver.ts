import { setCustomGenreResolver } from "../data/index/loader";
import { getCustomGenre } from "../features/customGenre/customGenreDb";
setCustomGenreResolver((id) => getCustomGenre(id));
export {};
