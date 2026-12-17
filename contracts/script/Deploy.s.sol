// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {SquawkRegistry} from "../src/core/SquawkRegistry.sol";
import {SquawkAccount} from "../src/core/SquawkAccount.sol";
import {SquawkAccountFactory} from "../src/core/SquawkAccountFactory.sol";
import {SquawkCalls} from "../src/core/SquawkCalls.sol";
import {SquawkFeeRouter} from "../src/core/SquawkFeeRouter.sol";
import {SquawkRouter} from "../src/spot/SquawkRouter.sol";
import {SquawkHook} from "../src/spot/SquawkHook.sol";
import {SquawkOracle} from "../src/perps/SquawkOracle.sol";
import {SequencerHeartbeat} from "../src/perps/SequencerHeartbeat.sol";
import {SquawkPerps} from "../src/perps/SquawkPerps.sol";
import {SquawkVault} from "../src/perps/SquawkVault.sol";
import {SquawkSessionManager} from "../src/agents/SquawkSessionManager.sol";
import {SquawkGovernor} from "../src/gov/SquawkGovernor.sol";
import {Guardian} from "../src/gov/Guardian.sol";
import {ISquawkCallsView, ISquawkVault, ISquawkFeeRouter, ISquawkAccountFactory} from "../src/interfaces/ISquawk.sol";
import {IPoolManager, HookFlags} from "../src/interfaces/IV4.sol";

/// @notice Robinhood Chain (4663) deployment. NOT run as part of the build — run only by Carynyx after audit,
/// V-checks and (for perps) the legal sign-off. Key is read from env by name and never printed.
///
///   DEPLOYER_PRIVATE_KEY   (required, never logged)
///   SQUAWK_GOV_OWNER       Safe multisig that owns the timelock (V26)
///   SQUAWK_GUARDIAN_OWNER  separate Safe for the pause-only Guardian
///   SQUAWK_TREASURY, SQUAWK_INSURANCE
///   PERPS_ENABLED          "true" only with docs/legal-signoff.md present (CI-enforced)
///
///   forge script script/Deploy.s.sol --rpc-url $RPC_URL_4663 --broadcast      (do not run without sign-off)
contract Deploy is Script {
    // packages/config/src/{tokens,feeds,uniswap}.ts — verified entries only
    address constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address constant FEED_BTC_USD = 0xa2c5184bF03d373Dc9dE4876eb4Bce595B460251;
    address constant FEED_ETH_USD = 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9;
    address constant FEED_USDG_USD = 0x61B7e5650328764B076A108EFF5fa7282a1B9aD2;
    // V1 (docs/verification-log.md): 69-byte deterministic-deployment proxy present on 4663
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    // V6: runtime code hash of the PoolManager; identical to v4-core@bea7f6d after masking its one immutable.
    bytes32 constant POOL_MANAGER_CODEHASH = 0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626;
    bytes32 constant CREATE2_DEPLOYER_CODEHASH = 0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989;
    // V10 (7-day round-history walk, docs/verification.json): ETH/USD max observed gap 31,629 s (8.8 h), BTC/USD
    // 28,059 s (7.8 h), USDG/USD 86,427 s (24 h heartbeat). maxAge = observed max gap + margin, per feed.
    uint32 constant ETH_FEED_MAX_AGE = 10 hours;
    uint32 constant BTC_FEED_MAX_AGE = 10 hours;
    uint32 constant USDG_FEED_MAX_AGE = 26 hours;

    struct D {
        SquawkGovernor governor;
        Guardian guardian;
        SquawkRegistry registry;
        SquawkOracle oracle;
        SequencerHeartbeat heartbeat;
        SquawkVault vault;
        SquawkAccountFactory factory;
        SquawkCalls calls;
        SquawkPerps perps;
        SquawkFeeRouter feeRouter;
        SquawkRouter router;
        SquawkHook hook;
        SquawkSessionManager sessions;
        SquawkAccount accountImpl;
    }

    struct Config {
        uint256 pk; // never logged
        address govOwner;
        address guardianOwner;
        address treasury;
        address insurance;
        bool perpsEnabled;
    }

    /// @notice Entry point for `forge script`: reads the config from env by name.
    function run() external returns (D memory) {
        return deployWith(
            Config({
                pk: vm.envUint("DEPLOYER_PRIVATE_KEY"),
                govOwner: vm.envAddress("SQUAWK_GOV_OWNER"),
                guardianOwner: vm.envAddress("SQUAWK_GUARDIAN_OWNER"),
                treasury: vm.envAddress("SQUAWK_TREASURY"),
                insurance: vm.envAddress("SQUAWK_INSURANCE"),
                perpsEnabled: vm.envOr("PERPS_ENABLED", false)
            })
        );
    }

    /// @notice The whole deployment. Public so fork tests run exactly this code without mutating process env.
    function deployWith(Config memory c) public returns (D memory d) {
        require(block.chainid == 4663, "Deploy: Robinhood Chain only");
        require(POOL_MANAGER.codehash == POOL_MANAGER_CODEHASH, "Deploy: PoolManager codehash (V6)");
        require(CREATE2_DEPLOYER.codehash == CREATE2_DEPLOYER_CODEHASH, "Deploy: CREATE2 deployer (V1)");
        uint256 pk = c.pk;
        address deployer = vm.addr(pk);
        address govOwner = c.govOwner;
        address guardianOwner = c.guardianOwner;
        address treasury = c.treasury;
        address insurance = c.insurance;
        bool perpsEnabled = c.perpsEnabled;
        // §0.10 legal gate: perps never deploy to mainnet without the owner-written sign-off file
        if (perpsEnabled) require(vm.exists("../docs/legal-signoff.md"), "Deploy: docs/legal-signoff.md missing");

        vm.startBroadcast(pk);
        d.governor = new SquawkGovernor(govOwner, 48 hours);
        d.guardian = new Guardian(guardianOwner);
        address g = address(d.guardian);
        // the deployer is governor during wiring only; handed to the timelock at the end
        d.registry = new SquawkRegistry(deployer, g);
        d.oracle = new SquawkOracle();
        d.heartbeat = new SequencerHeartbeat(deployer, g);
        d.vault = new SquawkVault(deployer, g, USDG);
        d.factory = new SquawkAccountFactory();
        d.calls = new SquawkCalls(deployer, g, ISquawkAccountFactory(address(d.factory)));
        d.perps = new SquawkPerps(
            deployer, g, d.registry, d.oracle, d.heartbeat, ISquawkVault(address(d.vault)), USDG,
            ISquawkAccountFactory(address(d.factory))
        );
        d.feeRouter =
            new SquawkFeeRouter(deployer, g, ISquawkCallsView(address(d.calls)), address(d.vault), insurance, treasury);
        d.router = new SquawkRouter(deployer, g, IPoolManager(POOL_MANAGER), d.registry, d.oracle);
        d.hook = _deployHook(deployer, g, d.registry, d.feeRouter);
        d.sessions = new SquawkSessionManager(deployer, g, d.perps, d.calls, d.registry, d.oracle);
        d.accountImpl = new SquawkAccount(
            d.registry, d.router, d.perps, d.calls, d.oracle, address(d.sessions), address(d.factory), USDG
        );
        d.factory.initImplementation(address(d.accountImpl));

        d.perps.setWiring(ISquawkFeeRouter(address(d.feeRouter)), address(d.calls));
        d.calls.setPerps(address(d.perps));
        d.vault.setPerps(address(d.perps));
        d.feeRouter.setNotifier(address(d.perps), true);
        d.feeRouter.setNotifier(address(d.router), true);
        d.feeRouter.setNotifier(address(d.hook), true);
        d.router.setWiring(ISquawkFeeRouter(address(d.feeRouter)), ISquawkCallsView(address(d.calls)), address(d.hook));
        d.registry.setHookAllowed(address(d.hook), true);

        // tokens (codehash read live; must equal the V-check evidence recorded in docs/verification-log.md)
        d.registry.addToken(USDG, 6, FEED_USDG_USD, USDG_FEED_MAX_AGE, SquawkRegistry.TokenRole.COLLATERAL, 50_000, USDG.codehash);
        d.registry.addToken(WETH, 18, FEED_ETH_USD, ETH_FEED_MAX_AGE, SquawkRegistry.TokenRole.SPOT, 0, WETH.codehash);

        if (perpsEnabled) {
            d.registry.addMarket(
                keccak256("BTC-USD"), FEED_BTC_USD, SquawkRegistry.MarketKind.CRYPTO, address(0), _crypto(40_000_000e18)
            );
            d.registry.addMarket(
                keccak256("ETH-USD"), FEED_ETH_USD, SquawkRegistry.MarketKind.CRYPTO, address(0), _crypto(20_000_000e18)
            );
        }

        // hand every governed contract to the timelock
        address tl = address(d.governor);
        d.registry.setGovernor(tl);
        d.heartbeat.setGovernor(tl);
        d.vault.setGovernor(tl);
        d.calls.setGovernor(tl);
        d.perps.setGovernor(tl);
        d.feeRouter.setGovernor(tl);
        d.router.setGovernor(tl);
        d.hook.setGovernor(tl);
        d.sessions.setGovernor(tl);
        vm.stopBroadcast();

        _write(d);
    }

    function _crypto(uint256 depth) internal pure returns (SquawkRegistry.MarketParams memory) {
        return SquawkRegistry.MarketParams({
            depthUsd: depth,
            maxSkewBps: 200,
            maxPremiumBps: 300,
            openFeeBps: 6,
            mmrBps: 250,
            maxLeverage: 10,
            oiCapBps: 2500,
            maxAgeOpenSec: BTC_FEED_MAX_AGE, // V10: max observed gap 7.8 h (BTC) / 8.8 h (ETH) + margin
            maxAgeCloseSec: 12 hours
        });
    }

    /// @dev Mine a CREATE2 salt whose address carries exactly SquawkHook.FLAGS in its low 14 bits.
    function _deployHook(address deployer, address g, SquawkRegistry registry, SquawkFeeRouter feeRouter)
        internal
        returns (SquawkHook hook)
    {
        bytes memory init = abi.encodePacked(
            type(SquawkHook).creationCode,
            abi.encode(deployer, g, IPoolManager(POOL_MANAGER), registry, ISquawkFeeRouter(address(feeRouter)))
        );
        bytes32 initHash = keccak256(init);
        uint160 flags = HookFlags.BEFORE_INITIALIZE | HookFlags.BEFORE_SWAP | HookFlags.AFTER_SWAP
            | HookFlags.AFTER_SWAP_RETURNS_DELTA;
        for (uint256 salt; salt < 500_000; ++salt) {
            address a = address(
                uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, bytes32(salt), initHash))))
            );
            if (uint160(a) & HookFlags.ALL_HOOK_MASK == flags && a.code.length == 0) {
                (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(bytes32(salt), init));
                require(ok && a.code.length != 0, "Deploy: hook create2 failed");
                return SquawkHook(a);
            }
        }
        revert("Deploy: no hook salt found");
    }

    /// @dev Only a real broadcast writes deployments/4663.json (that file means "deployed"). Dry runs
    /// (`forge script` without --broadcast) and fork tests only log the simulated addresses.
    function _write(D memory d) internal {
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            console2.log("SIMULATION ONLY - nothing written. Simulated addresses:");
            console2.log("SquawkGovernor", address(d.governor));
            console2.log("Guardian", address(d.guardian));
            console2.log("SquawkRegistry", address(d.registry));
            console2.log("SquawkOracle", address(d.oracle));
            console2.log("SequencerHeartbeat", address(d.heartbeat));
            console2.log("SquawkVault", address(d.vault));
            console2.log("SquawkAccountFactory", address(d.factory));
            console2.log("SquawkAccountImpl", address(d.accountImpl));
            console2.log("SquawkCalls", address(d.calls));
            console2.log("SquawkPerps", address(d.perps));
            console2.log("SquawkFeeRouter", address(d.feeRouter));
            console2.log("SquawkRouter", address(d.router));
            console2.log("SquawkHook", address(d.hook));
            console2.log("SquawkSessionManager", address(d.sessions));
            return;
        }
        string memory k = "deployments";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "SquawkGovernor", address(d.governor));
        vm.serializeAddress(k, "Guardian", address(d.guardian));
        vm.serializeAddress(k, "SquawkRegistry", address(d.registry));
        vm.serializeAddress(k, "SquawkOracle", address(d.oracle));
        vm.serializeAddress(k, "SequencerHeartbeat", address(d.heartbeat));
        vm.serializeAddress(k, "SquawkVault", address(d.vault));
        vm.serializeAddress(k, "SquawkAccountFactory", address(d.factory));
        vm.serializeAddress(k, "SquawkAccountImpl", address(d.accountImpl));
        vm.serializeAddress(k, "SquawkCalls", address(d.calls));
        vm.serializeAddress(k, "SquawkPerps", address(d.perps));
        vm.serializeAddress(k, "SquawkFeeRouter", address(d.feeRouter));
        vm.serializeAddress(k, "SquawkRouter", address(d.router));
        vm.serializeAddress(k, "SquawkHook", address(d.hook));
        string memory out = vm.serializeAddress(k, "SquawkSessionManager", address(d.sessions));
        vm.writeJson(out, "./deployments/4663.json");
        console2.log("deployments written to deployments/4663.json");
    }
}
