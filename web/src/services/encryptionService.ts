
// @ts-ignore
import CryptoJS from 'crypto-js';

// 定义保存在本地存储（LocalStorage）中的隐私密钥名称
const KEY_STORAGE_NAME = 'MW_PRIVACY_KEY';

export const encryptionService = {
    // 获取用户保存在本地的加密密钥
    getKey(): string | null {
        return localStorage.getItem(KEY_STORAGE_NAME);
    },

    // 设置或更新本地的加密密钥
    setKey(key: string) {
        if (!key) {
            // 如果传入空字符串，则删除密钥，相当于取消加密功能
            localStorage.removeItem(KEY_STORAGE_NAME);
        } else {
            // 将密钥存入本地存储，供后续加解密使用
            localStorage.setItem(KEY_STORAGE_NAME, key);
        }
    },

    // 将对象数据加密成字符串，用于保存到数据库
    encrypt(data: any): string | null {
        const key = this.getKey();
        // 如果没有设置密钥，则不执行加密，返回 null
        if (!key) return null;

        try {
            // 1. 先将对象转换成 JSON 字符串
            const json = JSON.stringify(data);
            // 2. 使用 AES 算法进行加密，并转换成字符串格式输出
            return CryptoJS.AES.encrypt(json, key).toString();
        } catch (e) {
            console.error("Encryption failed", e);
            return null;
        }
    },

    // 将加密字符串解密回原始对象
    decrypt(ciphertext: string): any {
        const key = this.getKey();
        // 没有密钥无法解密
        if (!key) return null;

        try {
            // 1. 使用加密时相同的 Key 进行 AES 解密
            const bytes = CryptoJS.AES.decrypt(ciphertext, key);
            // 2. 将解密出来的字节流转换成 UTF-8 编码的字符串
            const decryptedData = bytes.toString(CryptoJS.enc.Utf8);
            // 3. 如果结果为空（可能是密钥错误），返回 null
            if (!decryptedData) return null;
            // 4. 将字符串解析回 JSON 对象
            return JSON.parse(decryptedData);
        } catch (e) {
            // 如果解密失败（通常是密钥不对），在控制台报错并返回 null
            console.error("Decryption failed", e);
            return null;
        }
    },

    // 用指定密钥试解一段密文（不改动已保存的密钥），用来在解锁时核对密钥
    canDecrypt(ciphertext: string, key: string): boolean {
        try {
            const text = CryptoJS.AES.decrypt(ciphertext, key).toString(CryptoJS.enc.Utf8);
            if (!text) return false;
            JSON.parse(text);
            return true;
        } catch {
            return false;
        }
    },

    // 检查当前应用是否已经配置了隐私密钥
    isConfigured(): boolean {
        return !!this.getKey();
    }
};
