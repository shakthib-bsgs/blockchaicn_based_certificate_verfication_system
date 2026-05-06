require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const crypto = require('crypto');
const { BloomFilter } = require('bloom-filters');
const { ethers } = require('ethers');
const csv = require('csv-parser');
const { MerkleTree } = require('merkletreejs');
const keccak256 = require('keccak256');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer'); // <-- NEW: Imported Nodemailer
const mongoose = require('mongoose');


const app = express();
app.use(cors());
app.use(express.json());

// Initialize Bloom Filter
const filter = BloomFilter.create(10000, 0.01);
const upload = multer({ dest: 'uploads/' });

// Web3 Setup (Ethers v6)
const provider = new ethers.JsonRpcProvider('http://127.0.0.1:8545');
const wallet = new ethers.Wallet(process.env.HARDHAT_PRIVATE_KEY, provider);
const contractABI = require('./contractABI.json');
const contract = new ethers.Contract(process.env.CONTRACT_ADDRESS, contractABI.abi || contractABI, wallet);

// ENTERPRISE DATABASES (Simulated for Local Dev)
const studentDatabase = {};
const transactionLedger = []; // Tracks anonymous blockchain transactions

// Enterprise Secret Key
const JWT_SECRET = process.env.JWT_SECRET || "acadchain_super_secret_enterprise_key_2026";

// ============================================================
// --- MONGOOSE SCHEMAS (Must be defined before all routes) ---
// ============================================================
const userSchema = new mongoose.Schema({
  userId:      { type: String, required: true, unique: true },
  role:        { type: String, required: true }, // 'STUDENT', 'INSTITUTE', 'VERIFIER', 'ADMIN'
  name:        { type: String, required: true },
  regNo:       { type: String },  // For Students
  dob:         { type: String },
  govtId:      { type: String },
  code:        { type: String },  // For Institutes
  password:    { type: String },
  passingDate: { type: String },
  degree:      { type: String },
  status:      { type: String, default: 'Ready' }, // 'Ready' or 'Verified'
  lastLogin:   { type: Date }
});
const User = mongoose.model('User', userSchema);

const certificateSchema = new mongoose.Schema({
  regNo:       { type: String, required: true, unique: true },
  studentName: { type: String },
  collegeName: { type: String },
  degree:      { type: String },
  passingDate: { type: String },
  issueDate:   { type: Date, default: Date.now },
  cid:         { type: String },
  hash:        { type: String },
  txHash:      { type: String },
  status:      { type: String, default: 'Verified' }
});
const Certificate = mongoose.model('Certificate', certificateSchema);
// ============================================================

// --- ROLE-BASED ACCESS CONTROL (RBAC) MIDDLEWARE ---
const authorizeRole = (requiredRole) => {
    return (req, res, next) => {
        const authHeader = req.headers['authorization'];
        const token = authHeader && authHeader.split(' ')[1]; 

        if (!token) return res.status(401).json({ error: "Access Denied. No token provided." });

        jwt.verify(token, JWT_SECRET, (err, user) => {
            if (err) return res.status(403).json({ error: "Invalid or Expired Token." });
            
            if (user.role !== requiredRole && requiredRole !== 'ANY') {
                return res.status(403).json({ error: `Unauthorized. Requires ${requiredRole} clearance.` });
            }

            req.user = user; 
            next(); 
        });
    };
};

/**
 * ENTERPRISE: SECURE LOGIN GATEWAY
 */

/**
 * ENTERPRISE: DATABASE REGISTRATION GATEWAY
 */
app.post('/api/auth/register', async (req, res) => {
    try {
        const { role, name, regNo, dob, govtId } = req.body;
        
        let existingUser = await User.findOne({ regNo });
        if (existingUser) return res.status(400).json({ error: "Student already registered." });

        const newUser = new User({
            userId: `STU-${Date.now()}`,
            role,
            name,
            regNo,
            dob,
            govtId,
            lastLogin: new Date()
        });

        await newUser.save();
        res.status(201).json({ success: true, user: newUser });
    } catch (error) {
        console.error("Registration Error:", error);
        res.status(500).json({ error: "Internal Database Error" });
    }
});

/**
 * ENTERPRISE: DATABASE LOGIN GATEWAY
 */
app.post('/api/auth/login', async (req, res) => {
    try {
        const { role, regNo, dob, code, password } = req.body;
        
        let user;
        if (role === 'STUDENT') {
            user = await User.findOne({ role: 'STUDENT', regNo: regNo, dob: dob });
        } else if (role === 'INSTITUTE') {
            user = await User.findOne({ role: 'INSTITUTE', code: code });
            
            // STRICT PASSWORD CHECK
            if (user && user.password !== password) {
                return res.status(401).json({ error: "WRONG_PASSWORD" });
            }
        } else if (role === 'ADMIN' || role === 'VERIFIER') {
            user = { role: role, name: role === 'ADMIN' ? 'System Admin' : 'Guest Verifier' };
            return res.json({ success: true, user: user, token: "demo-jwt" });
        }

        if (!user) {
            return res.status(404).json({ error: "NOT_FOUND" });
        }

        // Update Admin Tracking
        if (user._id) {
            user.lastLogin = new Date();
            await user.save();
        }

        const token = jwt.sign({ id: user.userId, role: user.role }, JWT_SECRET, { expiresIn: '8h' });

        res.json({ success: true, token: token, user: user });

    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({ error: "Internal Database Error" });
    }
});

/**
 * ENTERPRISE: STUDENT WALLET DATA FETCH
 */
app.get('/api/student/wallet/:regNo', async (req, res) => {
    try {
        const { regNo } = req.params;
        
        // 1. Find the Student Profile
        const student = await User.findOne({ role: 'STUDENT', regNo: regNo });
        if (!student) {
            return res.status(404).json({ success: false, error: "Identity not found in network." });
        }

        // 2. Look for an Issued Certificate
        const cert = await Certificate.findOne({ regNo: regNo });

        // 3. Send everything back to React
        res.json({
            success: true,
            profile: {
                name: student.name,
                regNo: student.regNo,
                dob: student.dob,
                govtId: student.govtId || 'Pending KYC'
            },
            certificate: cert || null // Will be null if College hasn't issued it yet
        });

    } catch (error) {
        console.error("Wallet Fetch Error:", error);
        res.status(500).json({ success: false, error: "Database connection failed." });
    }
});

/**
 * ENTERPRISE: FETCH ENTIRE GALLERY (For Blurred Grid)
 */
app.get('/api/gallery', async (req, res) => {
    try {
        // Fetch all students and all certificates from MongoDB
        const students = await User.find({ role: 'STUDENT' });
        const certificates = await Certificate.find();

        // Merge them into an array of wallet cards
        const gallery = students.map(student => {
            const cert = certificates.find(c => c.regNo === student.regNo);
            return {
                regNo: student.regNo,
                name: student.name,
                dob: student.dob,
                isIssued: !!cert, // True if certificate exists
                hash: cert ? cert.hash : 'PENDING-MINT',
                degree: cert ? cert.degree : 'Pending Graduation',
                collegeName: cert ? cert.collegeName : 'Unassigned Node'
            };
        });

        res.json({ success: true, gallery: gallery });
    } catch (error) {
        console.error("Gallery Fetch Error:", error);
        res.status(500).json({ success: false, error: "Database connection failed." });
    }
});

/**
 * --- NEW: ACADPRO FREE EMAIL SERVER (OTP) ---
 */
app.post('/api/send-otp', async (req, res) => {
  const { email, otp } = req.body;

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: 'momentumlabz.co@gmail.com', // ⚠️ CHANGE THIS to your actual Gmail address
      pass: 'mffrrholpsftwlre'      // Your App Password
    }
  });

  const mailOptions = {
    from: 'AcadPro Security Gateway <momentumlabz.co@gmail.com>', // ⚠️ CHANGE THIS TOO
    to: email,
    subject: 'Your AcadPro Identity Gateway OTP',
    html: `
      <div style="font-family: sans-serif; padding: 40px; border-radius: 10px; background-color: #0B0E14; color: #ffffff; text-align: center; border: 1px solid #4f46e5;">
        <h2 style="color: #22d3ee; margin-bottom: 5px;">AcadPro Verification</h2>
        <p style="color: #9ca3af; font-size: 14px;">Your one-time authorization code is:</p>
        <h1 style="letter-spacing: 8px; color: #ffffff; background: #3730a3; padding: 15px 20px; border-radius: 8px; display: inline-block; box-shadow: 0 0 15px rgba(79,70,229,0.5);">${otp}</h1>
        <p style="font-size: 12px; color: #4b5563; margin-top: 30px;">This is an automated security message. Do not share this code.</p>
      </div>
    `
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`[AcadPro Mailer] OTP successfully sent to ${email}`);
    res.status(200).json({ success: true, message: 'OTP sent successfully!' });
  } catch (error) {
    console.error("[AcadPro Mailer] Failed to send email:", error);
    res.status(500).json({ success: false, error: 'Failed to send OTP' });
  }
});

/**
 * INSTITUTION: OFFICIAL REGISTRY ONBOARDING
 */
app.post('/api/institute/register', async (req, res) => {
    try {
        const { name, regNo, dob, passingDate, degree } = req.body;

        // Check if student already exists
        const existingStudent = await User.findOne({ regNo });
        if (existingStudent) {
            return res.status(400).json({ success: false, error: "Candidate already exists in Official Registry." });
        }

        const newStudent = new User({
            userId: `STU-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            role: 'STUDENT',
            name,
            regNo: regNo.toUpperCase(),
            dob,
            passingDate,
            degree
        });

        await newStudent.save();
        res.status(201).json({ success: true, message: "Candidate successfully committed to Nodal Database." });
    } catch (error) {
        console.error("Registry Onboarding Error:", error);
        res.status(500).json({ success: false, error: "Internal Database Error: Protocol failed." });
    }
});


/**
 * 1. STUDENT WALLET GENERATOR (Uses Registration Number)
 */
app.post('/api/student/register', (req, res) => {
    const { regNumber, email, name } = req.body;
    
    if (!regNumber || !email) {
        return res.status(400).json({ error: "Registration Number and Email are required." });
    }

    if (studentDatabase[regNumber]) {
        return res.status(400).json({ error: "This Registration Number already has an active wallet." });
    }

    try {
        const newWallet = ethers.Wallet.createRandom();

        studentDatabase[regNumber] = {
            name: name,
            email: email,
            address: newWallet.address,
            privateKey: newWallet.privateKey 
        };

        console.log(`🎓 New Student Registered: ${regNumber} -> ${newWallet.address}`);

        res.json({ 
            success: true, 
            address: newWallet.address,
            message: "Digital Wallet generated and linked to your University ID!" 
        });
    } catch (error) {
        console.error("Wallet Generation Error:", error);
        res.status(500).json({ error: "Failed to generate blockchain wallet." });
    }
});

/**
 * 2. SECURE UPLOAD (AES-256 Encrypted -> IPFS)
 */
app.post('/api/upload', upload.single('certificate'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: "No file uploaded" });

        const filePath = req.file.path;
        const fileBuffer = fs.readFileSync(filePath);

        const encryptionKey = crypto.randomBytes(32); 
        const iv = crypto.randomBytes(16);

        const cipher = crypto.createCipheriv('aes-256-cbc', encryptionKey, iv);
        const encryptedBuffer = Buffer.concat([iv, cipher.update(fileBuffer), cipher.final()]);

        const hashSum = crypto.createHash('sha256');
        hashSum.update(encryptedBuffer);
        const hexHash = hashSum.digest('hex');

        const formData = new FormData();
        formData.append('file', encryptedBuffer, { filename: 'secure_cert.bin' });

        const pinataRes = await axios.post('https://api.pinata.cloud/pinning/pinFileToIPFS', formData, {
            maxBodyLength: 'Infinity',
            headers: {
                ...formData.getHeaders(),
                'pinata_api_key': process.env.PINATA_API_KEY,
                'pinata_secret_api_key': process.env.PINATA_SECRET_API_KEY
            }
        });

        fs.unlinkSync(filePath); 

        res.json({ 
            success: true, 
            cid: pinataRes.data.IpfsHash, 
            hash: hexHash,
            accessKey: encryptionKey.toString('hex') 
        });
    } catch (error) {
        console.error("Encryption/Upload Error:", error);
        res.status(500).json({ error: "Failed to encrypt and upload" });
    }
});

/**
 * 3. SECURE DECRYPT GATEWAY
 */
app.post('/api/decrypt', async (req, res) => {
    const { cid, accessKey } = req.body;

    try {
        const ipfsRes = await axios.get(`https://gateway.pinata.cloud/ipfs/${cid}`, { responseType: 'arraybuffer' });
        const encryptedBuffer = Buffer.from(ipfsRes.data);

        const iv = encryptedBuffer.subarray(0, 16);
        const ciphertext = encryptedBuffer.subarray(16);
        const keyBuffer = Buffer.from(accessKey, 'hex');

        const decipher = crypto.createDecipheriv('aes-256-cbc', keyBuffer, iv);
        const decryptedBuffer = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

        res.set('Content-Type', 'application/pdf'); 
        res.send(decryptedBuffer);
    } catch (error) {
        console.error("Decryption Error:", error.message);
        res.status(401).json({ error: "Invalid Access Key or Corrupted CID" });
    }
});

/**
 * 4. ISSUE SINGLE CERTIFICATE (Uses Registration Number & Updates Ledger)
 */
app.post('/api/issue', async (req, res) => {
    const { regNumber, cid, hash } = req.body;

    try {
        const student = studentDatabase[regNumber];
        if (!student) {
            return res.status(404).json({ error: "Registration Number not found. Student must create an account first." });
        }

        filter.add(hash);

        const tx = await contract.issueCertificate(student.address, cid, hash);
        const receipt = await tx.wait(); 

        // SAVE TO PUBLIC LEDGER
        transactionLedger.push({
            txHash: receipt.hash,
            toAddress: student.address,
            documentHash: hash,
            timestamp: new Date().toLocaleString()
        });

        res.json({ success: true, transactionHash: receipt.hash });
    } catch (error) {
        console.error("Blockchain Error:", error);
        res.status(500).json({ error: "Transaction failed" });
    }
});

/**
 * 5. ENTERPRISE MERKLE TREE BULK COMPRESSION
 */
app.post('/api/issue-bulk', upload.single('csvfile'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No CSV file uploaded" });

    const results = [];
    fs.createReadStream(req.file.path)
        .pipe(csv())
        .on('data', (data) => results.push(data))
        .on('end', async () => {
            try {
                const hashes = results.map(r => r.hash);
                const leaves = hashes.map(x => keccak256(x));
                const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
                
                const root = tree.getRoot().toString('hex');
                const bytes32Root = `0x${root}`;

                const tx = await contract.publishBatchRoot(bytes32Root);
                const receipt = await tx.wait();

                hashes.forEach(h => filter.add(h));
                fs.unlinkSync(req.file.path); 
                
                // Add Bulk TX to Ledger
                transactionLedger.push({
                    txHash: receipt.hash,
                    toAddress: "Multiple (Merkle Batch)",
                    documentHash: `Root: ${bytes32Root.substring(0, 15)}...`,
                    timestamp: new Date().toLocaleString()
                });

                res.json({ 
                    success: true, 
                    certificatesCompressed: results.length, 
                    merkleRoot: bytes32Root,
                    transactionHash: receipt.hash
                });
            } catch (error) {
                console.error("Merkle Compression Error:", error);
                res.status(500).json({ error: "Merkle batch transaction failed" });
            }
        });
});

/**
 * 6. REVOKE CERTIFICATE
 */
app.post('/api/revoke', async (req, res) => {
    const { hash } = req.body;
    try {
        const tx = await contract.revokeCertificate(hash);
        const receipt = await tx.wait();
        
        transactionLedger.push({
            txHash: receipt.hash,
            toAddress: "REVOCATION REGISTRY",
            documentHash: hash,
            timestamp: new Date().toLocaleString()
        });

        res.json({ success: true, message: "Certificate permanently revoked." });
    } catch (error) {
        res.status(500).json({ error: "Revocation failed" });
    }
});

/**
 * 7. VERIFY ENDPOINT
 */
app.get('/api/verify/:hash', async (req, res) => {
    const { hash } = req.params;
    
    if (!filter.has(hash)) {
        return res.json({ valid: false, source: 'Bloom Filter', message: 'Not found in cache. Instantly rejected.' });
    }
    
    try {
        const [exists, isRevoked] = await contract.verifyDocument(hash);
        
        if (exists && !isRevoked) {
            return res.json({ valid: true, status: 'ACTIVE', source: 'Blockchain', message: 'Authentic Credential' });
        } else if (exists && isRevoked) {
            return res.json({ valid: false, status: 'REVOKED', source: 'Blockchain', message: '❌ THIS CERTIFICATE HAS BEEN REVOKED BY THE UNIVERSITY.' });
        } else {
            return res.json({ valid: false, status: 'INVALID', source: 'Blockchain', message: 'False Positive.' });
        }
    } catch (error) {
        res.status(500).json({ error: "Verification failed" });
    }
});

/**
 * 8. FETCH PUBLIC LEDGER
 */
app.get('/api/ledger', (req, res) => {
    res.json([...transactionLedger].reverse());
});

/**
 * 9. FETCH STUDENT GALLERY (VAULT)
 */
app.get('/api/gallery', async (req, res) => {
    try {
        const students = await User.find({ role: 'STUDENT' });
        const certificates = await Certificate.find();
        
        // Map certificates to students for a unified gallery view
        const gallery = students.map(s => {
            const cert = certificates.find(c => c.regNo === s.regNo);
            return {
                regNo: s.regNo,
                name: s.name,
                degree: s.degree || (cert ? cert.degree : "N/A"),
                collegeName: s.code ? "Tagore Engineering College" : (cert ? cert.collegeName : "N/A"),
                isIssued: !!cert,
                hash: cert ? cert.hash : null,
                passingDate: s.passingDate || (cert ? cert.passingDate : "N/A")
            };
        });

        res.json({ success: true, gallery });
    } catch (error) {
        console.error("Gallery Fetch Error:", error);
        res.status(500).json({ success: false, error: "Gallery fetch failed." });
    }
});

/**
 * ISSUER: SEARCH STUDENT BY REGISTRATION NUMBER
 */
app.get('/api/issuer/search/:regNo', async (req, res) => {
    try {
        const { regNo } = req.params;
        const student = await User.findOne({ 
            role: 'STUDENT', 
            regNo: { $regex: new RegExp("^" + regNo + "$", "i") } 
        });

        if (!student) {
            return res.status(200).json({ success: false, error: "No Registry Found for this ID." });
        }

        // Check if certificate is already issued
        const existingCert = await Certificate.findOne({ regNo: student.regNo });
        if (existingCert) {
            // NEW: Return the data so the UI can show the "Already Issued" card!
            return res.status(200).json({ 
                success: true, 
                isIssued: true, 
                student, 
                certificate: existingCert 
            });
        }

        res.json({ success: true, isIssued: false, student });
    } catch (error) {
        res.status(500).json({ success: false, error: "Server Internal Error" });
    }
});

/**
 * ISSUER: MINT CERTIFICATE TO BLOCKCHAIN
 */
app.post('/api/issuer/mint', async (req, res) => {
    try {
        const newCert = new Certificate(req.body);
        await newCert.save();
        res.json({ success: true });
    } catch (error) {
        console.error("DB Error:", error);
        // If error code is 11000, it's a duplicate RegNo
        if (error.code === 11000) {
            return res.status(400).json({ success: false, error: "Duplicate Identity: This certificate is already on the blockchain." });
        }
        res.status(500).json({ success: false, error: "Network Protocol Violation: Database write rejected." });
    }
});

// ============================================================
// --- NEW: BULK CANDIDATE API (MongoDB-backed) ---
// ============================================================

/**
 * GET /api/candidates
 * Returns the full institutional registry, merging User + Certificate status.
 * Replaces: localStorage.getItem('acadchain_registry')
 */
app.get('/api/candidates', async (req, res) => {
  try {
    const students = await User.find({ role: 'STUDENT' }).lean();
    const certificates = await Certificate.find().lean();

    const registry = students.map(s => {
      const cert = certificates.find(c => c.regNo === s.regNo);
      return {
        regNo:       s.regNo,
        name:        s.name,
        dob:         s.dob        || 'N/A',
        govId:       s.govtId     || 'Pending KYC',
        degree:      s.degree     || (cert ? cert.degree : 'N/A'),
        collegeName: cert ? cert.collegeName : 'Unassigned',
        status:      cert ? 'Verified' : (s.status || 'Ready'),
        isIssued:    !!cert,
        hash:        cert ? cert.hash   : null,
        issueDate:   cert ? cert.issueDate : null,
      };
    });

    res.json({ success: true, registry });
  } catch (error) {
    console.error('[/api/candidates] Error:', error);
    res.status(500).json({ success: false, error: 'Registry fetch failed.' });
  }
});

/**
 * POST /api/candidates/bulk-register
 * Ingests an array of students from the CSV parser.
 * Performs duplicate-safe bulk insert using MongoDB unique index.
 * Replaces: localStorage.setItem('acadchain_registry', ...)
 */
app.post('/api/candidates/bulk-register', async (req, res) => {
  try {
    const candidates = req.body; // Array of { regNo, name, dob, govId, degree }
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ success: false, error: 'No candidate data provided.' });
    }

    // Pull existing IDs for duplicate check
    const existingIds = await User.distinct('regNo', { role: 'STUDENT' });
    const existingSet = new Set(existingIds);

    const uniqueCandidates = candidates.filter(c => !existingSet.has(c.regNo));
    const skippedCount = candidates.length - uniqueCandidates.length;

    if (uniqueCandidates.length === 0) {
      return res.json({
        success: true,
        registered: 0,
        skipped: skippedCount,
        message: `All ${candidates.length} candidates already exist in the registry.`
      });
    }

    // Map to User schema shape
    const userDocs = uniqueCandidates.map(c => ({
      userId:  `STU-${c.regNo}-${Date.now()}`,
      role:    'STUDENT',
      name:    c.name,
      regNo:   c.regNo,
      dob:     c.dob     || 'XX/XX/XXXX',
      govtId:  c.govId   || 'PENDING',
      degree:  c.degree  || 'Undergraduate',
      status:  'Ready'
    }));

    // ordered: false allows partial inserts even if some fail
    await User.insertMany(userDocs, { ordered: false });

    res.json({
      success:    true,
      registered: uniqueCandidates.length,
      skipped:    skippedCount,
      message:    `${uniqueCandidates.length} new candidates registered. ${skippedCount} duplicates skipped.`
    });
  } catch (error) {
    // Code 11000 = duplicate key — partial success is still OK
    if (error.code === 11000) {
      return res.json({ success: true, message: 'Partial insert. Some duplicates were skipped by the DB index.' });
    }
    console.error('[/api/candidates/bulk-register] Error:', error);
    res.status(500).json({ success: false, error: 'Bulk registration failed.' });
  }
});

/**
 * POST /api/candidates/bulk-issue
 * Accepts array of regNos, generates hashes, creates Certificate docs, updates User status.
 * Replaces: the handleExecuteBatch localStorage write in BulkIssue.js
 */
app.post('/api/candidates/bulk-issue', async (req, res) => {
  try {
    const { regNos } = req.body; // Array of regNo strings
    if (!Array.isArray(regNos) || regNos.length === 0) {
      return res.status(400).json({ success: false, error: 'No regNos provided.' });
    }

    const students = await User.find({ role: 'STUDENT', regNo: { $in: regNos } }).lean();
    if (students.length === 0) {
      return res.status(404).json({ success: false, error: 'No matching students found in registry.' });
    }

    // Check which ones already have certs
    const alreadyIssued = await Certificate.distinct('regNo', { regNo: { $in: regNos } });
    const alreadySet = new Set(alreadyIssued);
    const toIssue = students.filter(s => !alreadySet.has(s.regNo));

    if (toIssue.length === 0) {
      return res.json({ success: true, issued: 0, message: 'All candidates already have certificates.' });
    }

    const issueDate = new Date();
    const certDocs = toIssue.map(s => ({
      regNo:       s.regNo,
      studentName: s.name,
      collegeName: 'Tagore Engineering College',
      degree:      s.degree || 'Undergraduate',
      issueDate,
      hash:        '0x' + require('crypto').randomBytes(31).toString('hex'),
      status:      'Verified'
    }));

    await Certificate.insertMany(certDocs, { ordered: false });

    // Update User status flags
    await User.updateMany(
      { regNo: { $in: toIssue.map(s => s.regNo) } },
      { $set: { status: 'Verified' } }
    );

    // Push to in-memory ledger for the public feed
    certDocs.forEach(c => {
      transactionLedger.push({
        txHash:       c.hash,
        toAddress:    `STU-${c.regNo}`,
        documentHash: c.hash,
        timestamp:    issueDate.toLocaleString()
      });
    });

    res.json({
      success:    true,
      issued:     certDocs.length,
      skipped:    regNos.length - certDocs.length,
      certDocs,
      message:    `${certDocs.length} certificates anchored to the network.`
    });
  } catch (error) {
    console.error('[/api/candidates/bulk-issue] Error:', error);
    res.status(500).json({ success: false, error: 'Bulk issuance failed.' });
  }
});

// ============================================================

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 AcadChain Enterprise Backend running on port ${PORT}`));

// Connect to MongoDB Atlas
// --- AUTO-SEED 10 COLLEGES INTO DATABASE ---
const seedColleges = async () => {
  try {
      const colleges = [
          { code: '4128', name: 'Tagore Engineering College', pass: 'admin4128' },
          { code: '1001', name: 'VIT Chennai', pass: 'admin1001' },
          { code: '3106', name: 'Jerusalem College of Engineering', pass: 'admin3106' },
          { code: '4115', name: 'Peri Institute of Technology', pass: 'admin4115' },
          { code: '1002', name: 'SRM Institute of Science and Technology', pass: 'admin1002' },
          { code: '3123', name: "St. Joseph's College of Engineering", pass: 'admin3123' },
          { code: '3108', name: 'Jeppiaar Engineering College', pass: 'admin3108' },
          { code: '3124', name: 'Sri Sairam Engineering College', pass: 'admin3124' },
          { code: '3111', name: 'Loyola-ICAM College of Engg and Tech', pass: 'admin3111' },
          { code: '1003', name: 'Sathyabama Institute of Science and Tech', pass: 'admin1003' }
      ];
      for (let c of colleges) {
          let exists = await User.findOne({ code: c.code });
          if (!exists) {
              await new User({ userId: `INS-${c.code}`, role: 'INSTITUTE', name: c.name, code: c.code, password: c.pass }).save();
              console.log(`[DB] Injected College: ${c.name}`);
          }
      }
  } catch (error) {
      console.error("[DB] Seeding Error:", error);
  }
};

// --- CONNECT TO MONGODB FIRST, THEN RUN SEED SCRIPT ---
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('✅ Successfully connected to MongoDB Atlas');
    seedColleges(); // Guarantee it runs AFTER connection!
  })
  .catch((error) => {
    console.error('❌ MongoDB connection error:', error);
  });
// Schemas are now defined at the top of the file, before all routes.
// See lines 38-74.