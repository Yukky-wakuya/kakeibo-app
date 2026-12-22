import { createContext, useContext } from "react";

/** 画面の切り替え（ページの id を渡す） */
export const NavigateContext = createContext<(page: string) => void>(() => {});

export const useNavigate = () => useContext(NavigateContext);
