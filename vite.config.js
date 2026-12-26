import transfer from "./api/transfer.js";
const register = (server) => {
  server.middlewares.use("/api/transfer", transfer);
};
export default {
  plugins: [
    {
      name: "local-transfer",
      configureServer: register,
      configurePreviewServer: register,
    },
  ],
};
