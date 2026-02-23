import { createContext, useContext, ReactNode } from "react";

interface OpenAIKeyContextType {
    apiKey: string;
    hasKey: boolean;
}

const OpenAIKeyContext = createContext<OpenAIKeyContextType>({
    apiKey: "",
    hasKey: false,
});

export const useOpenAIKey = () => useContext(OpenAIKeyContext);

export const OpenAIKeyProvider = ({ children }: { children: ReactNode }) => {
    const apiKey = import.meta.env.VITE_OPENAI_API_KEY || "";

    return (
        <OpenAIKeyContext.Provider value={{ apiKey, hasKey: !!apiKey }}>
            {children}
        </OpenAIKeyContext.Provider>
    );
};
