/**
 * ICubraVaultRounds (vault v2, Phase 2), written from contracts/contracts/interfaces/ICubraVaultRounds.sol
 * (docs/interfaces/CHANGES.md, 2026-12-23) until contracts/exports carries it. JSON form, so the main bundle needs no
 * human-readable ABI parser. Regenerate from the signatures listed in the comment of chain/rounds.ts.
 */
export const roundsAbi = [
  {
    name: 'DepositedToRound',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'address',
        name: 'wallet',
        indexed: true
      }
    ]
  },
  {
    name: 'DepositRoundClosed',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'uint256',
        name: 'slots'
      }
    ]
  },
  {
    name: 'DepositRoundClaimed',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'address',
        name: 'profile',
        indexed: true
      }
    ]
  },
  {
    name: 'WithdrawalRequested',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'address',
        name: 'profile',
        indexed: true
      },
      {
        type: 'bool',
        name: 'toUSDC'
      }
    ]
  },
  {
    name: 'WithdrawalRoundClosed',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'uint256',
        name: 'slots'
      }
    ]
  },
  {
    name: 'PaidOut',
    type: 'event',
    inputs: [
      {
        type: 'uint256',
        name: 'round',
        indexed: true
      },
      {
        type: 'address',
        name: 'destination',
        indexed: true
      },
      {
        type: 'bool',
        name: 'toUSDC'
      }
    ]
  },
  {
    name: 'CubraVaultRoundNotClosable',
    type: 'error',
    inputs: []
  },
  {
    name: 'CubraVaultRoundNotClosed',
    type: 'error',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      }
    ]
  },
  {
    name: 'CubraVaultZeroAddress',
    type: 'error',
    inputs: []
  },
  {
    name: 'closeDepositRound',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [],
    outputs: []
  },
  {
    name: 'claimDepositRound',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      }
    ],
    outputs: []
  },
  {
    name: 'requestWithdrawal',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      {
        type: 'bytes32',
        name: 'amount'
      },
      {
        type: 'bytes32',
        name: 'destination'
      },
      {
        type: 'bool',
        name: 'toUSDC'
      },
      {
        type: 'bytes',
        name: 'inputProof'
      }
    ],
    outputs: []
  },
  {
    name: 'closeWithdrawalRound',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      {
        type: 'bool',
        name: 'toUSDC'
      }
    ],
    outputs: []
  },
  {
    name: 'payOut',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      },
      {
        type: 'address',
        name: 'destination'
      }
    ],
    outputs: []
  },
  {
    name: 'maxRoundSize',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'uint256'
      }
    ]
  },
  {
    name: 'minRoundSize',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'uint256'
      }
    ]
  },
  {
    name: 'roundWindow',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'uint256'
      }
    ]
  },
  {
    name: 'depositRoundCount',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'uint256'
      }
    ]
  },
  {
    name: 'currentDepositRound',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'bool',
        name: 'open'
      },
      {
        type: 'uint256',
        name: 'id'
      }
    ]
  },
  {
    name: 'depositRound',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      }
    ],
    outputs: [
      {
        type: 'tuple',
        components: [
          {
            type: 'uint32',
            name: 'slots'
          },
          {
            type: 'uint64',
            name: 'openedAt'
          },
          {
            type: 'bool',
            name: 'closed'
          },
          {
            type: 'bool',
            name: 'closable'
          }
        ]
      }
    ]
  },
  {
    name: 'hasClaimedDepositRound',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      },
      {
        type: 'address',
        name: 'profile'
      }
    ],
    outputs: [
      {
        type: 'bool'
      }
    ]
  },
  {
    name: 'withdrawalRoundCount',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'uint256'
      }
    ]
  },
  {
    name: 'currentWithdrawalRound',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'bool',
        name: 'toUSDC'
      }
    ],
    outputs: [
      {
        type: 'bool',
        name: 'open'
      },
      {
        type: 'uint256',
        name: 'id'
      }
    ]
  },
  {
    name: 'withdrawalRound',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      }
    ],
    outputs: [
      {
        type: 'tuple',
        components: [
          {
            type: 'uint32',
            name: 'slots'
          },
          {
            type: 'uint64',
            name: 'openedAt'
          },
          {
            type: 'bool',
            name: 'closed'
          },
          {
            type: 'bool',
            name: 'closable'
          },
          {
            type: 'bool',
            name: 'toUSDC'
          }
        ]
      }
    ]
  },
  {
    name: 'hasBeenPaidOut',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      },
      {
        type: 'address',
        name: 'destination'
      }
    ],
    outputs: [
      {
        type: 'bool'
      }
    ]
  },
  {
    name: 'depositSlotHandles',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      },
      {
        type: 'uint256',
        name: 'index'
      }
    ],
    outputs: [
      {
        type: 'bytes32',
        name: 'profile'
      },
      {
        type: 'bytes32',
        name: 'amount'
      }
    ]
  },
  {
    name: 'withdrawalSlotHandles',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        type: 'uint256',
        name: 'roundId'
      },
      {
        type: 'uint256',
        name: 'index'
      }
    ],
    outputs: [
      {
        type: 'bytes32',
        name: 'destination'
      },
      {
        type: 'bytes32',
        name: 'amount'
      }
    ]
  }
] as const;
