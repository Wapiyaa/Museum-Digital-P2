import { useEffect, useState } from "react";
import { ethers } from "ethers";

const AI_BASE_URL = import.meta.env.VITE_AI_API_URL || "http://127.0.0.1:8000";
const PINATA_JWT = import.meta.env.VITE_PINATA_JWT || "";
const CONTRACT_ADDRESS =
  import.meta.env.VITE_CONTRACT_ADDRESS_LOCAL ||
  import.meta.env.VITE_CONTRACT_ADDRESS_SEPOLIA ||
  "0x5FbDB2315678afecb367f032d93F642f64180aa3";

const HARDHAT_CHAIN_ID_DEC = 31337n;
const HARDHAT_CHAIN_ID_HEX = "0x7a69";
const HARDHAT_RPC_URL = import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545";

const CONTRACT_ABI = [
  "function CURATOR_ROLE() external view returns (bytes32)",
  "function DEFAULT_ADMIN_ROLE() external view returns (bytes32)",
  "function hasRole(bytes32 role, address account) external view returns (bool)",
  "function grantRole(bytes32 role, address account) external",
  "function mintEdition(address to, uint256 editionId, uint256 previousTokenId, string memory uri, string memory catalogHash) external returns (uint256)",
  "function tokenURI(uint256 tokenId) external view returns (string memory)",
  "function ownerOf(uint256 tokenId) external view returns (address)",
  "function tokenEditions(uint256 tokenId) external view returns (uint256 editionId, uint256 version, uint256 previousTokenId, address curator, string memory catalogHash, bool exists)",
  "event EditionMinted(uint256 indexed tokenId, uint256 indexed editionId, uint256 version, address indexed curator, string tokenURI)",
];

function extractErrorMessage(err, fallback) {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  if (typeof err.reason === "string" && err.reason) return err.reason;
  if (typeof err.shortMessage === "string" && err.shortMessage) return err.shortMessage;
  if (typeof err.message === "string" && err.message && err.message !== "[object Object]") {
    return err.message;
  }
  if (typeof err.details === "string" && err.details) return err.details;
  if (typeof err.error === "string" && err.error) return err.error;
  if (typeof err.error?.details === "string" && err.error.details) return err.error.details;
  if (typeof err.error?.message === "string" && err.error.message) return err.error.message;
  try {
    return JSON.stringify(err);
  } catch {
    return fallback;
  }
}

function ipfsToHttp(uri) {
  if (!uri) return "";
  if (uri.startsWith("ipfs://")) {
    return `https://gateway.pinata.cloud/ipfs/${uri.replace(/^ipfs:\/\//, "")}`;
  }
  return uri;
}

async function computeSha256Hex(file) {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return "0x" + hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ensureHardhatNetwork() {
  if (!window.ethereum) return;
  const currentChainId = await window.ethereum.request({ method: "eth_chainId" });
  if (currentChainId?.toLowerCase() === HARDHAT_CHAIN_ID_HEX) return;

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: HARDHAT_CHAIN_ID_HEX }],
    });
  } catch (switchErr) {
    const code = switchErr?.code ?? switchErr?.data?.originalError?.code;
    if (code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: HARDHAT_CHAIN_ID_HEX,
            chainName: "Hardhat Local",
            rpcUrls: [HARDHAT_RPC_URL],
            nativeCurrency: {
              name: "Hardhat ETH",
              symbol: "HARDHAT",
              decimals: 18,
            },
          },
        ],
      });
    } else {
      throw switchErr;
    }
  }
}

async function assertContractDeployed(provider) {
  let info = "";
  try {
    const net = await provider.getNetwork();
    const block = await provider.getBlockNumber();
    info = ` [DIAG v3 | RPC: ${HARDHAT_RPC_URL} | chainId: ${net.chainId} | blok terakhir: ${block}]`;
  } catch (e) {
    throw new Error(
      `Tidak bisa terhubung ke node Hardhat di ${HARDHAT_RPC_URL} (${extractErrorMessage(e, "gagal")}). ` +
        "Pastikan 'npx hardhat node' masih berjalan."
    );
  }
  const code = await provider.getCode(CONTRACT_ADDRESS);
  if (!code || code === "0x") {
    throw new Error(
      `Node di ${HARDHAT_RPC_URL} tidak punya kontrak di alamat ${CONTRACT_ADDRESS}.${info}`
    );
  }
}

async function getNodeNonce(address) {
  const rpcProvider = new ethers.JsonRpcProvider(HARDHAT_RPC_URL);
  return await rpcProvider.getTransactionCount(address, "pending");
}

export default function App() {
  const [account, setAccount] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const [title, setTitle] = useState("");
  const [editionId, setEditionId] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [category, setCategory] = useState("Patung / Arca");
  const [confidence, setConfidence] = useState(null);
  const [description, setDescription] = useState("");
  const [isPredicting, setIsPredicting] = useState(false);
  const [isMinting, setIsMinting] = useState(false);

  const [items, setItems] = useState([]);
  const [galleryMsg, setGalleryMsg] = useState("");
  const [activeItem, setActiveItem] = useState(null);
  const [question, setQuestion] = useState("");
  const [chatHistory, setChatHistory] = useState([]);
  const [isAsking, setIsAsking] = useState(false);

  async function connectWallet() {
    if (!window.ethereum) {
      setStatusMsg("MetaMask tidak terdeteksi di browser.");
      return;
    }

    try {
      await ensureHardhatNetwork();
      await window.ethereum.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      });
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      setAccount(accounts?.[0] || "");
      setStatusMsg(accounts?.[0] ? `Wallet terhubung: ${accounts[0]}` : "Wallet terhubung.");
    } catch (err) {
      if (err?.code === 4001) {
        setStatusMsg("Koneksi atau pemilihan akun dibatalkan di MetaMask.");
        return;
      }
      console.error("Connect wallet raw error:", err);
      setStatusMsg(
        `Gagal menghubungkan wallet: ${extractErrorMessage(err, "Terjadi kesalahan pada MetaMask.")}`
      );
    }
  }

  async function fetchJsonWithFallback(uri) {
    const cid = uri.replace(/^ipfs:\/\//, "");
    const gateways = [
      `https://gateway.pinata.cloud/ipfs/${cid}`,
      `https://ipfs.io/ipfs/${cid}`,
      `https://dweb.link/ipfs/${cid}`,
    ];
    for (const url of gateways) {
      try {
        const res = await fetch(url);
        if (res.ok) return await res.json();
      } catch {
        // coba gateway berikutnya
      }
    }
    return null;
  }

  async function loadGallery() {
    if (!CONTRACT_ADDRESS) {
      setGalleryMsg("Alamat kontrak belum diatur.");
      return;
    }
    try {
      // Baca langsung dari node (bukan lewat MetaMask) supaya tidak kena cache basi MetaMask.
      const provider = new ethers.JsonRpcProvider(HARDHAT_RPC_URL);
      await assertContractDeployed(provider);
      const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, provider);
      const loaded = [];

      for (let tokenId = 1; tokenId <= 50; tokenId++) {
        let edition;
        try {
          edition = await contract.tokenEditions(tokenId);
        } catch (err) {
          console.error(`tokenEditions(${tokenId}) gagal:`, err);
          continue;
        }
        if (!edition.exists) continue;

        const uri = await contract.tokenURI(tokenId).catch(() => "");
        const owner = await contract.ownerOf(tokenId).catch(() => "");
        let meta = {
          name: `Koleksi #${tokenId} (Edisi #${edition.editionId.toString()})`,
          category: "Koleksi Museum",
          description: "",
          image: "",
        };

        try {
          if (uri.startsWith("ipfs://") || uri.startsWith("http")) {
            const json = uri.startsWith("ipfs://")
              ? await fetchJsonWithFallback(uri)
              : await fetch(uri).then((r) => (r.ok ? r.json() : null));
            if (json) {
              meta = { ...meta, ...json, name: json.name || meta.name, category: json.category || meta.category };
            }
          }
        } catch (metaErr) {
          console.warn(`Metadata token ${tokenId} gagal dimuat:`, metaErr);
        }

        loaded.push({
          tokenId,
          editionId: edition.editionId.toString(),
          version: edition.version.toString(),
          catalogHash: edition.catalogHash,
          tokenUri: uri,
          imageUrl: ipfsToHttp(meta.image),
          title: meta.name,
          category: meta.category,
          description: meta.description,
          owner,
        });
      }

      setItems(loaded);
      setGalleryMsg(loaded.length === 0 ? "Belum ada koleksi yang tercatat di kontrak ini." : "");
      if (loaded.length > 0) {
        setActiveItem((prev) => prev ?? loaded[0]);
      }
    } catch (err) {
      console.error("Load gallery error:", err);
      setItems([]);
      setGalleryMsg(`Gagal memuat galeri: ${extractErrorMessage(err, "Kesalahan tidak diketahui.")}`);
    }
  }

  useEffect(() => {
    loadGallery();
  }, [account]);

  useEffect(() => {
    if (!window.ethereum) return;
    const handleAccountsChanged = (accounts) => {
      setAccount(accounts[0] || "");
      setStatusMsg(accounts[0] ? `Akun diganti ke ${accounts[0]}` : "Wallet terputus.");
    };
    window.ethereum.on("accountsChanged", handleAccountsChanged);
    return () => {
      window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
    };
  }, []);

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handlePredict() {
    if (!selectedFile) {
      setStatusMsg("Pilih foto koleksi terlebih dahulu.");
      return;
    }
    setIsPredicting(true);
    setStatusMsg("Menjalankan klasifikasi AI...");
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch(`${AI_BASE_URL}/predict`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(data, "Gagal memprediksi gambar."));

      setCategory(data.kategori);
      setConfidence(data.confidence);
      if (!description) {
        setDescription(data.draf_deskripsi || "");
      }
      setStatusMsg(`Prediksi AI: ${data.kategori} (${(data.confidence * 100).toFixed(1)}%)`);
    } catch (err) {
      console.error("Predict error:", err);
      setStatusMsg(`Error AI: ${extractErrorMessage(err, "Gagal memprediksi gambar.")}`);
    } finally {
      setIsPredicting(false);
    }
  }

  async function uploadToPinata(file, metadataObj) {
    const cleanedJwt = PINATA_JWT.trim().replace(/^["']|["']$/g, "");
    if (!cleanedJwt) {
      throw new Error("VITE_PINATA_JWT belum diisi di file .env.");
    }

    const imgForm = new FormData();
    imgForm.append("file", file);

    const imgRes = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { Authorization: `Bearer ${cleanedJwt}` },
      body: imgForm,
    });
    const imgData = await imgRes.json().catch(() => ({}));
    if (!imgRes.ok) {
      throw new Error(
        extractErrorMessage(imgData, `Gagal upload gambar ke Pinata (HTTP ${imgRes.status}).`)
      );
    }

    const imageUri = `ipfs://${imgData.IpfsHash}`;
    const fullMetadata = {
      ...metadataObj,
      image: imageUri,
    };

    const metaRes = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cleanedJwt}`,
      },
      body: JSON.stringify({ pinataContent: fullMetadata }),
    });
    const metaData = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      throw new Error(
        extractErrorMessage(metaData, `Gagal upload metadata ke Pinata (HTTP ${metaRes.status}).`)
      );
    }

    return `ipfs://${metaData.IpfsHash}`;
  }

  async function handleMint(e) {
  e.preventDefault();
  if (!window.ethereum) {
    setStatusMsg("MetaMask tidak terdeteksi di browser.");
    return;
  }
  if (!selectedFile || !title.trim() || !editionId.trim()) {
    setStatusMsg("Lengkapi judul koleksi, ID edisi, dan foto.");
    return;
  }

  setIsMinting(true);
  try {
    setStatusMsg("Menghitung hash katalog & mengunggah ke IPFS...");
    const catalogHash = await computeSha256Hex(selectedFile);
    const tokenUri = await uploadToPinata(selectedFile, {
      name: title.trim(),
      category,
      description: description.trim(),
    });

    setStatusMsg("Memastikan jaringan Hardhat Local & menunggu konfirmasi MetaMask...");
    await ensureHardhatNetwork();

    const provider = new ethers.BrowserProvider(window.ethereum);
    const network = await provider.getNetwork();
    if (network.chainId !== HARDHAT_CHAIN_ID_DEC) {
      throw new Error(
        `Jaringan aktif masih Chain ID ${network.chainId}. Pilih Hardhat Local (31337) di MetaMask.`
      );
    }

    await assertContractDeployed(new ethers.JsonRpcProvider(HARDHAT_RPC_URL));

    const signer = await provider.getSigner();
    const recipientAddress = await signer.getAddress();
    setAccount(recipientAddress);

    const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
    const txOverrides = {};
    if (network.chainId === HARDHAT_CHAIN_ID_DEC) {
      txOverrides.nonce = await getNodeNonce(recipientAddress);
    }

    const tx = await contract.mintEdition(
      recipientAddress,
      BigInt(editionId.trim()),
      0n,
      tokenUri,
      catalogHash,
      txOverrides
    );
    const receipt = await tx.wait();

    const minted = receipt.logs
      .map((log) => {
        try {
          return contract.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed?.name === "EditionMinted");
    if (!minted) {
      throw new Error("Transaksi terkirim tetapi event EditionMinted tidak ditemukan. NFT tidak tercetak.");
    }

    setStatusMsg(`Minting berhasil! Token #${minted.args.tokenId.toString()} | Tx: ${receipt.hash}`);
    setTitle("");
    setEditionId("");
    setDescription("");
    setSelectedFile(null);
    setPreviewUrl("");
    await loadGallery();
  } catch (err) {
    console.error("Minting error:", err);
    setStatusMsg(`Gagal minting: ${extractErrorMessage(err, "Terjadi kesalahan saat minting.")}`);
  } finally {
    setIsMinting(false);
  }
}

  async function handleAskGuide(e) {
    e.preventDefault();
    if (!activeItem || !question.trim()) return;

    const userQ = question.trim();
    setQuestion("");
    setChatHistory((prev) => [...prev, { role: "user", text: userQ }]);
    setIsAsking(true);

    try {
      const res = await fetch(`${AI_BASE_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artifact_title: activeItem.title,
          artifact_category: activeItem.category,
          catalog_description: activeItem.description || "Tidak ada deskripsi katalog tambahan.",
          question: userQ,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(data, "Gagal mendapat jawaban pemandu."));

      setChatHistory((prev) => [...prev, { role: "assistant", text: data.answer }]);
    } catch (err) {
      console.error("Chat error:", err);
      setChatHistory((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Error: ${extractErrorMessage(err, "Gagal mendapat jawaban pemandu.")}`,
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24, fontFamily: "sans-serif" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, lineHeight: 1.2 }}>Museum Digital Terpadu</h1>
          <p style={{ margin: "8px 0 0", color: "#888", wordBreak: "break-all" }}>Kontrak: {CONTRACT_ADDRESS}</p>
        </div>
        <button onClick={connectWallet} style={{ padding: "10px 16px", cursor: "pointer" }}>
          {account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Hubungkan MetaMask"}
        </button>
      </header>

      {statusMsg && (
        <div style={{ padding: 12, background: "#f2f4f8", color: "#1a1a1a", borderRadius: 8, marginBottom: 20, wordBreak: "break-all" }}>
          {statusMsg}
        </div>
      )}

      <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 32 }}>
        <form onSubmit={handleMint} style={{ border: "1px solid #ddd", borderRadius: 10, padding: 18 }}>
          <h2>1. Unggah, Klasifikasi AI & Minting</h2>

          <div style={{ marginBottom: 12 }}>
            <label>Judul Koleksi</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Arca Ganesha"
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <label>ID Edisi Unik (Angka)</label>
            <input
              type="number"
              value={editionId}
              onChange={(e) => setEditionId(e.target.value)}
              placeholder="Contoh: 1001"
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <label>Foto Koleksi</label>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              style={{ display: "block", marginTop: 4 }}
            />
          </div>

          {previewUrl && (
            <img
              src={previewUrl}
              alt="Preview"
              style={{
                width: "100%",
                maxHeight: 220,
                objectFit: "cover",
                borderRadius: 8,
                marginBottom: 12,
              }}
            />
          )}

          <button
            type="button"
            onClick={handlePredict}
            disabled={isPredicting || !selectedFile}
            style={{ padding: "8px 14px", marginBottom: 12, cursor: "pointer" }}
          >
            {isPredicting ? "Memproses..." : "Prediksi Kategori dengan AI"}
          </button>

          <div style={{ marginBottom: 12 }}>
            <label>Kategori Koleksi</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            >
              <option value="Patung / Arca">Patung / Arca</option>
              <option value="Keramik / Gerabah">Keramik / Gerabah</option>
              <option value="Manuskrip / Prasasti">Manuskrip / Prasasti</option>
            </select>
            {confidence !== null && (
              <small style={{ color: "#555" }}>Confidence model: {(confidence * 100).toFixed(2)}%</small>
            )}
          </div>

          <div style={{ marginBottom: 14 }}>
            <label>Deskripsi Katalog Resmi</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Deskripsi faktual koleksi..."
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </div>

          <button type="submit" disabled={isMinting} style={{ padding: "10px 18px", cursor: "pointer" }}>
            {isMinting ? "Memproses Minting..." : "Simpan ke IPFS & Mint NFT"}
          </button>
        </form>

        <div style={{ border: "1px solid #ddd", borderRadius: 10, padding: 18 }}>
          <h2>2. Pemandu Dialog Katalog (LLM)</h2>
          {activeItem ? (
            <>
              <p style={{ margin: "0 0 6px" }}>
                <strong>Koleksi Aktif:</strong> {activeItem.title} ({activeItem.category})
              </p>
              <p style={{ margin: "0 0 12px", color: "#444", fontSize: 14 }}>
                {activeItem.description || "Belum ada deskripsi katalog."}
              </p>

              <div
                style={{
                  height: 220,
                  overflowY: "auto",
                  border: "1px solid #eee",
                  borderRadius: 8,
                  padding: 10,
                  marginBottom: 12,
                  background: "#fafafa",
                }}
              >
                {chatHistory.length === 0 ? (
                  <p style={{ color: "#777", fontSize: 14 }}>
                    Tanyakan fakta yang tercantum pada katalog koleksi terpilih.
                  </p>
                ) : (
                  chatHistory.map((msg, idx) => (
                    <div key={idx} style={{ marginBottom: 8 }}>
                      <strong>{msg.role === "user" ? "Pengunjung" : "Pemandu"}:</strong> {msg.text}
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleAskGuide} style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Tanyakan tentang koleksi ini..."
                  style={{ flex: 1, padding: 8 }}
                />
                <button type="submit" disabled={isAsking} style={{ padding: "8px 14px", cursor: "pointer" }}>
                  {isAsking ? "..." : "Kirim"}
                </button>
              </form>
            </>
          ) : (
            <p style={{ color: "#666" }}>Pilih salah satu koleksi di galeri untuk mulai bertanya.</p>
          )}
        </div>
      </section>

      <section>
        <h2>3. Galeri Koleksi Terverifikasi</h2>
        {galleryMsg && <p style={{ color: "#e5a000" }}>{galleryMsg}</p>}
        <button onClick={loadGallery} style={{ padding: "6px 12px", cursor: "pointer", marginBottom: 12 }}>
          Muat ulang galeri
        </button>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
            gap: 16,
          }}
        >
          {items.map((item) => (
            <div
              key={item.tokenId}
              onClick={() => {
                setActiveItem(item);
                setChatHistory([]);
              }}
              style={{
                border: activeItem?.tokenId === item.tokenId ? "2px solid #222" : "1px solid #ddd",
                borderRadius: 10,
                padding: 12,
                cursor: "pointer",
              }}
            >
              {item.imageUrl && (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  style={{
                    width: "100%",
                    height: 150,
                    objectFit: "cover",
                    borderRadius: 6,
                    marginBottom: 8,
                  }}
                />
              )}
              <div style={{ fontWeight: "bold" }}>{item.title}</div>
              <div style={{ fontSize: 13, color: "#555" }}>
                Token #{item.tokenId} • Edisi #{item.editionId} • v{item.version}
              </div>
              <div style={{ fontSize: 13, color: "#555", marginTop: 4 }}>{item.category}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}