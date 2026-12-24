/**
 * ICubraVaultRounds (vault v4, Phase 2 round 2), generated from contracts/exports/abi/ICubraVaultRounds.json plus the
 * vault's own CubraVault* errors (CubraVault.json), internalType dropped. JSON form: no human-readable ABI parser.
 * Regenerate when contracts/exports changes.
 * Added by hand from ICubraVaultRounds.sol until the exports have them: depositRound, withdrawalRound, claimDepositRounds, CubraVaultBatchTooLarge.
 */
export const roundsAbi = [
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "wallet",
        "type": "address"
      }
    ],
    "name": "DepositRefunded",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "profile",
        "type": "address"
      }
    ],
    "name": "DepositRoundClaimed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": false,
        "name": "slots",
        "type": "uint256"
      }
    ],
    "name": "DepositRoundClosed",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "wallet",
        "type": "address"
      }
    ],
    "name": "DepositedToRound",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "destination",
        "type": "address"
      },
      {
        "indexed": false,
        "name": "toUSDC",
        "type": "bool"
      }
    ],
    "name": "PaidOut",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "profile",
        "type": "address"
      }
    ],
    "name": "WithdrawalCancelled",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": true,
        "name": "profile",
        "type": "address"
      },
      {
        "indexed": false,
        "name": "toUSDC",
        "type": "bool"
      }
    ],
    "name": "WithdrawalRequested",
    "type": "event"
  },
  {
    "anonymous": false,
    "inputs": [
      {
        "indexed": true,
        "name": "round",
        "type": "uint256"
      },
      {
        "indexed": false,
        "name": "slots",
        "type": "uint256"
      }
    ],
    "name": "WithdrawalRoundClosed",
    "type": "event"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "cancelWithdrawal",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "claimDepositRound",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "closeDepositRound",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "toUSDC",
        "type": "bool"
      }
    ],
    "name": "closeWithdrawalRound",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "currentDepositRound",
    "outputs": [
      {
        "name": "open",
        "type": "bool"
      },
      {
        "name": "id",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "toUSDC",
        "type": "bool"
      }
    ],
    "name": "currentWithdrawalRound",
    "outputs": [
      {
        "name": "open",
        "type": "bool"
      },
      {
        "name": "id",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "depositRound",
    "outputs": [
      {
        "components": [
          {
            "name": "slots",
            "type": "uint32"
          },
          {
            "name": "openedAt",
            "type": "uint64"
          },
          {
            "name": "closed",
            "type": "bool"
          },
          {
            "name": "closable",
            "type": "bool"
          },
          {
            "name": "refundable",
            "type": "bool"
          },
          {
            "name": "liveSlots",
            "type": "uint32"
          }
        ],
        "name": "",
        "type": "tuple"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "depositRoundCount",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "index",
        "type": "uint256"
      }
    ],
    "name": "depositSlotHandles",
    "outputs": [
      {
        "name": "profile",
        "type": "bytes32"
      },
      {
        "name": "amount",
        "type": "bytes32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "wallet",
        "type": "address"
      }
    ],
    "name": "depositSlotOf",
    "outputs": [
      {
        "name": "hasSlot",
        "type": "bool"
      },
      {
        "name": "refunded",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "destination",
        "type": "address"
      }
    ],
    "name": "hasBeenPaidOut",
    "outputs": [
      {
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "profile",
        "type": "address"
      }
    ],
    "name": "hasClaimedDepositRound",
    "outputs": [
      {
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "maxRoundSize",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "minRoundSize",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "destination",
        "type": "address"
      }
    ],
    "name": "payOut",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "refundDeposit",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "amount",
        "type": "bytes32"
      },
      {
        "name": "destination",
        "type": "bytes32"
      },
      {
        "name": "toUSDC",
        "type": "bool"
      },
      {
        "name": "inputProof",
        "type": "bytes"
      }
    ],
    "name": "requestWithdrawal",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "roundWindow",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "stuckTimeout",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "destination",
        "type": "address"
      }
    ],
    "name": "unwrapRequestOf",
    "outputs": [
      {
        "name": "",
        "type": "bytes32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "withdrawalRound",
    "outputs": [
      {
        "components": [
          {
            "name": "slots",
            "type": "uint32"
          },
          {
            "name": "openedAt",
            "type": "uint64"
          },
          {
            "name": "closed",
            "type": "bool"
          },
          {
            "name": "closable",
            "type": "bool"
          },
          {
            "name": "toUSDC",
            "type": "bool"
          },
          {
            "name": "refundable",
            "type": "bool"
          },
          {
            "name": "liveSlots",
            "type": "uint32"
          }
        ],
        "name": "",
        "type": "tuple"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "withdrawalRoundCount",
    "outputs": [
      {
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "index",
        "type": "uint256"
      }
    ],
    "name": "withdrawalSlotHandles",
    "outputs": [
      {
        "name": "destination",
        "type": "bytes32"
      },
      {
        "name": "amount",
        "type": "bytes32"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "profile",
        "type": "address"
      }
    ],
    "name": "withdrawalSlotOf",
    "outputs": [
      {
        "name": "hasSlot",
        "type": "bool"
      },
      {
        "name": "cancelled",
        "type": "bool"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "name": "markets",
        "type": "address"
      }
    ],
    "name": "CubraVaultAlreadyBound",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "account",
        "type": "address"
      }
    ],
    "name": "CubraVaultAlreadyInRound",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "destination",
        "type": "address"
      }
    ],
    "name": "CubraVaultAlreadyPaid",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "CubraVaultBadRoundParams",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "caller",
        "type": "address"
      }
    ],
    "name": "CubraVaultHandleNotAllowed",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      },
      {
        "name": "account",
        "type": "address"
      }
    ],
    "name": "CubraVaultNoSlot",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "CubraVaultNotStuck",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "caller",
        "type": "address"
      }
    ],
    "name": "CubraVaultOnlyMarket",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "caller",
        "type": "address"
      }
    ],
    "name": "CubraVaultOnlyToken",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "CubraVaultRenounceByBinding",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "CubraVaultRoundNotClosable",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "roundId",
        "type": "uint256"
      }
    ],
    "name": "CubraVaultRoundNotClosed",
    "type": "error"
  },
  {
    "inputs": [
      {
        "name": "markets",
        "type": "address"
      }
    ],
    "name": "CubraVaultWrongMarkets",
    "type": "error"
  },
  {
    "inputs": [],
    "name": "CubraVaultZeroAddress",
    "type": "error"
  },
  {
    "type": "function",
    "name": "claimDepositRounds",
    "inputs": [
      {
        "name": "roundIds",
        "type": "uint256[]"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "error",
    "name": "CubraVaultBatchTooLarge",
    "inputs": [
      {
        "name": "slots",
        "type": "uint256"
      },
      {
        "name": "max",
        "type": "uint256"
      }
    ]
  }
] as const;
